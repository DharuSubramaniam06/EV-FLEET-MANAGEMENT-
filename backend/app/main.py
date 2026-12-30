
from pathlib import Path
from datetime import datetime, timezone
import json

import joblib
import numpy as np

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field

from app.routes import auth
from app.routes.battery_history import router as battery_history_router
from app.database import predictions_collection


# =========================================================
# APPLICATION CONFIGURATION
# =========================================================

app = FastAPI(
    title="EV Battery Intelligence Platform API",
    description=(
        "Predict current battery State of Health and future "
        "State of Health using battery operating features."
    ),
    version="3.4.0",
)

app.include_router(auth.router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =========================================================
# LOAD MODELS
# =========================================================

BASE_DIR = Path(__file__).resolve().parent.parent
MODEL_DIR = BASE_DIR / "model"

model = joblib.load(MODEL_DIR / "soh_model.pkl")
scaler = joblib.load(MODEL_DIR / "soh_scaler.pkl")
features = joblib.load(MODEL_DIR / "soh_features.pkl")

historical_model = joblib.load(
    MODEL_DIR / "historical_soh_model.pkl"
)

with open(
    MODEL_DIR / "historical_soh_features.json",
    "r",
    encoding="utf-8",
) as file:
    historical_features = json.load(file)

with open(
    MODEL_DIR / "historical_soh_metadata.json",
    "r",
    encoding="utf-8",
) as file:
    historical_metadata = json.load(file)

current_7_model = joblib.load(
    MODEL_DIR / "current_soh_7feature.pkl"
)

future_7_model = joblib.load(
    MODEL_DIR / "future_soh_7feature.pkl"
)

with open(
    MODEL_DIR / "model_metadata.json",
    "r",
    encoding="utf-8",
) as file:
    seven_feature_metadata = json.load(file)


EXPECTED_SEVEN_FEATURES = [
    "cycle",
    "charge_capacity",
    "temperature_avg",
    "temperature_max",
    "temperature_min",
    "internal_resistance",
    "charge_time",
]

SEVEN_FEATURES = seven_feature_metadata["feature_names"]

if SEVEN_FEATURES != EXPECTED_SEVEN_FEATURES:
    raise RuntimeError(
        "Seven-feature model configuration does not match "
        "the expected feature order."
    )


# =========================================================
# HELPERS
# =========================================================

def ensure_finite(values):
    if not np.isfinite(np.asarray(values, dtype=float)).all():
        raise HTTPException(
            status_code=422,
            detail="All input values must be finite numbers.",
        )


def get_input_values(data):
    if hasattr(data, "model_dump"):
        return data.model_dump()
    return data.dict()


def validate_temperature_range(data):
    if data.temperature_min > data.temperature_max:
        raise HTTPException(
            status_code=422,
            detail="temperature_min cannot exceed temperature_max.",
        )

    if not (
        data.temperature_min
        <= data.temperature_avg
        <= data.temperature_max
    ):
        raise HTTPException(
            status_code=422,
            detail=(
                "temperature_avg must be between "
                "temperature_min and temperature_max."
            ),
        )


def classify_soh(prediction):
    if prediction >= 90:
        return "Healthy"
    if prediction >= 80:
        return "Moderate"
    if prediction >= 70:
        return "Degraded"
    return "Critical"


def prepare_saved_inputs(data):
    """
    Prepare the model input dictionary.

    A legacy battery_id field may still be accepted by the request
    schemas for backward compatibility, but it is excluded from
    model inputs and never determines vehicle ownership.
    """
    values = get_input_values(data)
    values.pop("battery_id", None)
    return values


def resolve_prediction_owner(
    credentials: HTTPAuthorizationCredentials | None,
):
    """
    Resolve the authenticated vehicle user and registered vehicle.

    Anonymous users may calculate predictions, but predictions are
    saved to account history only for authenticated vehicle users.
    """
    if credentials is None:
        return None, None

    current_user = auth.get_current_user(credentials)

    if current_user.get("role") != "vehicle_user":
        raise HTTPException(
            status_code=403,
            detail=(
                "Only a vehicle-owner account can save predictions "
                "to its vehicle history."
            ),
        )

    vehicle = auth.get_user_vehicle(current_user)

    if not vehicle:
        raise HTTPException(
            status_code=404,
            detail="No vehicle is registered to this account.",
        )

    return current_user, vehicle


def save_prediction(
    prediction_data,
    prediction_type,
    input_data,
    current_user=None,
    vehicle=None,
):
    """
    Save prediction history against the authenticated user's vehicle.

    The vehicle is resolved from the logged-in account, not from a
    Battery ID supplied by the frontend.
    """
    if current_user is None or vehicle is None:
        return False

    record = {
        "user_id": current_user["_id"],
        "vehicle_id": vehicle["_id"],
        "battery_id": vehicle.get("battery_id"),
        "prediction_type": prediction_type,
        "input_features": input_data,
        **prediction_data,
        "created_at": datetime.now(timezone.utc),
    }

    # Preserve company association when it exists in the records.
    company_id = vehicle.get("company_id")

    if company_id is None:
        company_id = current_user.get("company_id")

    if company_id is not None:
        record["company_id"] = company_id

    try:
        predictions_collection.insert_one(record)
        return True
    except Exception as exc:
        # Log the exception server-side without exposing database
        # connection details or other internal information to clients.
        print(f"Failed to save prediction to MongoDB: {exc}")

        raise HTTPException(
            status_code=500,
            detail=(
                "Prediction was calculated but could not be saved "
                "to the database."
            ),
        ) from exc


# =========================================================
# REQUEST SCHEMAS
# =========================================================

class SOHInput(BaseModel):
    # Optional legacy field; not required for prediction or ownership.
    battery_id: str | None = None

    cycle: float = Field(ge=0)

    current_mean: float
    current_std: float = Field(ge=0)
    current_min: float
    current_max: float

    voltage_mean: float
    voltage_std: float = Field(ge=0)
    voltage_min: float
    voltage_max: float

    temperature_mean: float
    temperature_std: float = Field(ge=0)
    temperature_min: float
    temperature_max: float

    charge_capacity: float = Field(gt=0)
    duration: float = Field(ge=0)
    num_samples: float = Field(gt=0)


class FutureSOHInput(BaseModel):
    # Optional legacy field; not required for prediction or ownership.
    battery_id: str | None = None

    cycle: float = Field(ge=0)
    charge_capacity: float = Field(gt=0)

    temperature_avg: float
    temperature_max: float
    temperature_min: float

    internal_resistance: float = Field(ge=0)
    charge_time: float = Field(ge=0)

    soh_previous: float = Field(gt=0, le=120)
    soh_mean_previous_5: float = Field(gt=0, le=120)
    soh_mean_previous_20: float = Field(gt=0, le=120)

    capacity_mean_previous_5: float = Field(gt=0)
    capacity_mean_previous_20: float = Field(gt=0)


class SevenFeatureInput(BaseModel):
    # Optional legacy field; not required for prediction or ownership.
    battery_id: str | None = None

    cycle: float = Field(ge=0)
    charge_capacity: float = Field(gt=0)

    temperature_avg: float
    temperature_max: float
    temperature_min: float

    internal_resistance: float = Field(ge=0)
    charge_time: float = Field(ge=0)


# =========================================================
# HOME AND HEALTH
# =========================================================

@app.get("/")
def home():
    return {
        "message": "EV Battery Intelligence Platform API is running",
        "status": "success",
        "endpoints": [
            "/",
            "/health",
            "/model-info",
            "/future-model-info",
            "/seven-feature-model-info",
            "/predict-soh",
            "/predict-future-soh",
            "/predict-current-soh-7",
            "/predict-future-soh-7",
            "/battery-history/batteries",
            "/auth/me",
            "/auth/fleet/dashboard",
            "/auth/fleet/history",
            "/auth/vehicle/dashboard",
            "/auth/vehicle/history",
            "/docs",
        ],
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "existing_soh_model_loaded": model is not None,
        "historical_soh_model_loaded": historical_model is not None,
        "current_seven_feature_model_loaded": current_7_model is not None,
        "future_seven_feature_model_loaded": future_7_model is not None,
    }


# =========================================================
# MODEL INFORMATION
# =========================================================

@app.get("/model-info")
def model_info():
    return {
        "model": "Existing 19-feature SoH model",
        "features": list(features),
        "number_of_features": len(features),
    }


@app.get("/future-model-info")
def future_model_info():
    return {
        "model": "Original Historical Random Forest",
        "prediction_target": historical_metadata.get(
            "prediction_target", "future_soh"
        ),
        "prediction_horizon_cycles": historical_metadata.get(
            "prediction_horizon_cycles", 20
        ),
        "features": historical_features,
        "number_of_features": len(historical_features),
        "mae_percentage_points": historical_metadata.get(
            "mae_percentage_points"
        ),
        "rmse_percentage_points": historical_metadata.get(
            "rmse_percentage_points"
        ),
        "r2": historical_metadata.get("r2"),
    }


@app.get("/seven-feature-model-info")
def seven_feature_model_info():
    return seven_feature_metadata


# =========================================================
# EXISTING 19-FEATURE CURRENT SOH
# POST /predict-soh
# =========================================================

@app.post("/predict-soh")
def predict_soh(
    data: SOHInput,
    credentials: HTTPAuthorizationCredentials | None = Depends(
        auth.security
    ),
):
    if data.current_min > data.current_max:
        raise HTTPException(
            status_code=422,
            detail="current_min cannot exceed current_max.",
        )

    if data.voltage_min > data.voltage_max:
        raise HTTPException(
            status_code=422,
            detail="voltage_min cannot exceed voltage_max.",
        )

    if data.temperature_min > data.temperature_max:
        raise HTTPException(
            status_code=422,
            detail="temperature_min cannot exceed temperature_max.",
        )

    if not (
        data.temperature_min
        <= data.temperature_mean
        <= data.temperature_max
    ):
        raise HTTPException(
            status_code=422,
            detail=(
                "temperature_mean must be between "
                "temperature_min and temperature_max."
            ),
        )

    current_range = data.current_max - data.current_min
    voltage_range = data.voltage_max - data.voltage_min
    temperature_range = data.temperature_max - data.temperature_min

    input_array = np.asarray(
        [[
            data.cycle,
            data.current_mean,
            data.current_std,
            data.current_min,
            data.current_max,
            current_range,
            data.voltage_mean,
            data.voltage_std,
            data.voltage_min,
            data.voltage_max,
            voltage_range,
            data.temperature_mean,
            data.temperature_std,
            data.temperature_min,
            data.temperature_max,
            temperature_range,
            data.charge_capacity,
            data.duration,
            data.num_samples,
        ]],
        dtype=float,
    )

    ensure_finite(input_array)

    if input_array.shape[1] != len(features):
        raise HTTPException(
            status_code=500,
            detail=(
                f"Existing model expects {len(features)} features, "
                f"but the API constructed {input_array.shape[1]}."
            ),
        )

    input_values = prepare_saved_inputs(data)
    current_user, vehicle = resolve_prediction_owner(credentials)

    scaled_data = scaler.transform(input_array)
    prediction = float(model.predict(scaled_data)[0])
    ensure_finite([prediction])

    result = {
        "predicted_soh": round(prediction, 2),
        "degradation": round(100.0 - prediction, 2),
        "status": classify_soh(prediction),
        "model": "Existing 19-feature SoH model",
    }

    result["saved_to_database"] = save_prediction(
        result,
        "current_soh",
        input_values,
        current_user,
        vehicle,
    )

    return result


# =========================================================
# EXISTING 12-FEATURE FUTURE SOH
# POST /predict-future-soh
# =========================================================

@app.post(
    "/predict-future-soh",
    operation_id="predict_future_soh_v2",
)
def predict_future_soh(
    data: FutureSOHInput,
    credentials: HTTPAuthorizationCredentials | None = Depends(
        auth.security
    ),
):
    validate_temperature_range(data)

    input_values = prepare_saved_inputs(data)
    current_user, vehicle = resolve_prediction_owner(credentials)

    input_array = np.asarray(
        [[input_values[name] for name in historical_features]],
        dtype=float,
    )

    ensure_finite(input_array)

    prediction = float(historical_model.predict(input_array)[0])
    ensure_finite([prediction])

    result = {
        "predicted_future_soh": round(prediction, 2),
        "prediction_horizon_cycles": historical_metadata.get(
            "prediction_horizon_cycles", 20
        ),
        "model": "Original Historical Random Forest",
        "evaluation": {
            "mae_percentage_points": historical_metadata.get(
                "mae_percentage_points"
            ),
            "rmse_percentage_points": historical_metadata.get(
                "rmse_percentage_points"
            ),
            "r2": historical_metadata.get("r2"),
        },
        "interpretation": (
            "Estimated battery SoH 20 cycles after the supplied cycle. "
            "This is a dataset-based estimate, not a guarantee."
        ),
    }

    result["saved_to_database"] = save_prediction(
        result,
        "future_soh",
        input_values,
        current_user,
        vehicle,
    )

    return result


# =========================================================
# SEVEN-FEATURE CURRENT SOH
# POST /predict-current-soh-7
# =========================================================

@app.post("/predict-current-soh-7")
def predict_current_soh_7(
    data: SevenFeatureInput,
    credentials: HTTPAuthorizationCredentials | None = Depends(
        auth.security
    ),
):
    validate_temperature_range(data)

    input_values = prepare_saved_inputs(data)
    current_user, vehicle = resolve_prediction_owner(credentials)

    input_array = np.asarray(
        [[input_values[name] for name in SEVEN_FEATURES]],
        dtype=float,
    )

    ensure_finite(input_array)

    prediction = float(current_7_model.predict(input_array)[0])
    ensure_finite([prediction])

    result = {
        "predicted_soh": round(prediction, 2),
        "degradation": round(100.0 - prediction, 2),
        "status": classify_soh(prediction),
        "model": "Seven-feature Current SoH Random Forest",
        "features_used": len(SEVEN_FEATURES),
    }

    result["saved_to_database"] = save_prediction(
        result,
        "current_soh_7feature",
        input_values,
        current_user,
        vehicle,
    )

    return result


# =========================================================
# SEVEN-FEATURE FUTURE SOH
# POST /predict-future-soh-7
# =========================================================

@app.post("/predict-future-soh-7")
def predict_future_soh_7(
    data: SevenFeatureInput,
    credentials: HTTPAuthorizationCredentials | None = Depends(
        auth.security
    ),
):
    validate_temperature_range(data)

    input_values = prepare_saved_inputs(data)
    current_user, vehicle = resolve_prediction_owner(credentials)

    input_array = np.asarray(
        [[input_values[name] for name in SEVEN_FEATURES]],
        dtype=float,
    )

    ensure_finite(input_array)

    prediction = float(future_7_model.predict(input_array)[0])
    ensure_finite([prediction])

    future_metadata = seven_feature_metadata.get("future_model", {})

    result = {
        "predicted_future_soh": round(prediction, 2),
        "prediction_horizon_cycles": future_metadata.get(
            "prediction_horizon_cycles", 20
        ),
        "model": "Seven-feature Future SoH Random Forest",
        "evaluation": {
            "mae_percentage_points": future_metadata.get(
                "mae_percentage_points"
            ),
            "rmse_percentage_points": future_metadata.get(
                "rmse_percentage_points"
            ),
            "r2": future_metadata.get("r2"),
        },
        "interpretation": (
            "Estimated SoH 20 cycles after the supplied cycle. "
            "This is a dataset-based estimate, not a guarantee."
        ),
        "features_used": len(SEVEN_FEATURES),
    }

    result["saved_to_database"] = save_prediction(
        result,
        "future_soh_7feature",
        input_values,
        current_user,
        vehicle,
    )

    return result


# =========================================================
# REGISTER BATTERY HISTORY ROUTES
# =========================================================

app.include_router(battery_history_router)
