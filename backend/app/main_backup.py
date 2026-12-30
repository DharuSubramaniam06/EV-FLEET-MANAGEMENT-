from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import joblib
import numpy as np
from pathlib import Path


# ==================================================
# FASTAPI APPLICATION
# ==================================================

app = FastAPI(
    title="EV Battery SOH Prediction API",
    description="API for predicting Electric Vehicle battery State of Health",
    version="1.0.0"
)


# ==================================================
# CORS CONFIGURATION
# ==================================================
# Allows the React frontend running on localhost:5173
# to communicate with this FastAPI backend.

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==================================================
# LOAD TRAINED MODEL
# ==================================================

BASE_DIR = Path(__file__).resolve().parent.parent
MODEL_DIR = BASE_DIR / "model"

model = joblib.load(MODEL_DIR / "soh_model.pkl")
scaler = joblib.load(MODEL_DIR / "soh_scaler.pkl")
features = joblib.load(MODEL_DIR / "soh_features.pkl")


# ==================================================
# HOME ROUTE
# ==================================================

@app.get("/")
def home():
    return {
        "message": "EV Battery SOH Prediction API is running",
        "model": "Loaded successfully",
        "number_of_features": len(features)
    }


# ==================================================
# HEALTH CHECK ROUTE
# ==================================================

@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "model_loaded": True
    }


# ==================================================
# MODEL INFORMATION
# ==================================================

@app.get("/model-info")
def model_info():
    return {
        "features": features,
        "number_of_features": len(features)
    }


# ==================================================
# INPUT DATA MODEL
# ==================================================

class SOHInput(BaseModel):

    # ----------------------------------------------
    # Battery cycle
    # ----------------------------------------------

    cycle: float

    # ----------------------------------------------
    # Current features
    # ----------------------------------------------

    current_mean: float
    current_std: float
    current_min: float
    current_max: float

    # ----------------------------------------------
    # Voltage features
    # ----------------------------------------------

    voltage_mean: float
    voltage_std: float
    voltage_min: float
    voltage_max: float

    # ----------------------------------------------
    # Temperature features
    # ----------------------------------------------

    temperature_mean: float
    temperature_std: float
    temperature_min: float
    temperature_max: float

    # ----------------------------------------------
    # Other battery features
    # ----------------------------------------------

    charge_capacity: float
    duration: float
    num_samples: float


# ==================================================
# SOH PREDICTION ROUTE
# ==================================================

@app.post("/predict-soh")
def predict_soh(data: SOHInput):

    # ==================================================
    # 1. CALCULATE DERIVED FEATURES
    # ==================================================

    current_range = (
        data.current_max - data.current_min
    )

    voltage_range = (
        data.voltage_max - data.voltage_min
    )

    temperature_range = (
        data.temperature_max - data.temperature_min
    )


    # ==================================================
    # 2. CREATE FEATURE VECTOR
    # ==================================================
    #
    # IMPORTANT:
    # The order MUST match soh_features.pkl
    #
    # Total = 19 features
    # ==================================================

    input_data = [[

        # ----------------------------------------------
        # Feature 1
        # ----------------------------------------------

        data.cycle,


        # ----------------------------------------------
        # Current features
        # Features 2 - 6
        # ----------------------------------------------

        data.current_mean,
        data.current_std,
        data.current_min,
        data.current_max,
        current_range,


        # ----------------------------------------------
        # Voltage features
        # Features 7 - 11
        # ----------------------------------------------

        data.voltage_mean,
        data.voltage_std,
        data.voltage_min,
        data.voltage_max,
        voltage_range,


        # ----------------------------------------------
        # Temperature features
        # Features 12 - 16
        # ----------------------------------------------

        data.temperature_mean,
        data.temperature_std,
        data.temperature_min,
        data.temperature_max,
        temperature_range,


        # ----------------------------------------------
        # Other features
        # Features 17 - 19
        # ----------------------------------------------

        data.charge_capacity,
        data.duration,
        data.num_samples
    ]]


    # ==================================================
    # 3. CONVERT TO NUMPY ARRAY
    # ==================================================

    input_array = np.array(input_data)


    # ==================================================
    # 4. VERIFY FEATURE COUNT
    # ==================================================

    if input_array.shape[1] != len(features):
        return {
            "error": "Feature count mismatch",
            "expected_features": len(features),
            "received_features": input_array.shape[1]
        }


    # ==================================================
    # 5. SCALE INPUT
    # ==================================================

    scaled_data = scaler.transform(input_array)


    # ==================================================
    # 6. PREDICT SOH
    # ==================================================

    prediction = model.predict(scaled_data)[0]


    # Convert NumPy value to normal Python float
    soh_percentage = float(prediction)


    # ==================================================
    # 7. CALCULATE BATTERY STATUS
    # ==================================================

    if soh_percentage >= 90:

        status = "Healthy"

    elif soh_percentage >= 80:

        status = "Moderate"

    elif soh_percentage >= 70:

        status = "Degraded"

    else:

        status = "Critical"


    # ==================================================
    # 8. CALCULATE DEGRADATION
    # ==================================================

    degradation = 100 - soh_percentage


    # ==================================================
    # 9. RETURN RESULT
    # ==================================================

    return {
        "predicted_soh": round(soh_percentage, 2),
        "degradation": round(degradation, 2),
        "status": status
    }