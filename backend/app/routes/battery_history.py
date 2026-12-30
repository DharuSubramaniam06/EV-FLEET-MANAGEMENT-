
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException, Query

from app.database import battery_cycles_collection


router = APIRouter(
    prefix="/battery-history",
    tags=["Battery History"],
)

# Locate the model files inside backend/model
MODEL_DIR = Path(__file__).resolve().parents[2] / "model"

MODEL_PATH = MODEL_DIR / "historical_soh_model.pkl"
FEATURES_PATH = MODEL_DIR / "historical_soh_features.json"

# Load the trained historical model and its expected feature order
if not MODEL_PATH.exists():
    raise FileNotFoundError(f"Historical model not found: {MODEL_PATH}")

if not FEATURES_PATH.exists():
    raise FileNotFoundError(f"Feature file not found: {FEATURES_PATH}")

historical_model = joblib.load(MODEL_PATH)
historical_features = pd.read_json(FEATURES_PATH, typ="series").tolist()

EXPECTED_FEATURES = [
    "cycle",
    "charge_capacity",
    "temperature_avg",
    "temperature_max",
    "temperature_min",
    "internal_resistance",
    "charge_time",
    "soh_previous",
    "soh_mean_previous_5",
    "soh_mean_previous_20",
    "capacity_mean_previous_5",
    "capacity_mean_previous_20",
]

if historical_features != EXPECTED_FEATURES:
    raise RuntimeError(
        "Historical model feature order does not match "
        "the expected training features."
    )


def get_battery_history(battery_id: str) -> pd.DataFrame:
    """Retrieve and prepare historical cycles for one battery."""

    documents = list(
        battery_cycles_collection.find(
            {"battery_id": battery_id},
            {
                "_id": 0,
                "battery_id": 1,
                "cycle": 1,
                "QCharge": 1,
                "QDischarge": 1,
                "Tavg": 1,
                "Tmax": 1,
                "Tmin": 1,
                "IR": 1,
                "chargetime": 1,
                "soh": 1,
                "recorded_cycle_life": 1,
            },
        ).sort("cycle", 1)
    )

    if not documents:
        raise HTTPException(
            status_code=404,
            detail=f"No history found for battery '{battery_id}'.",
        )

    df = pd.DataFrame(documents)

    numeric_columns = [
        "cycle",
        "QCharge",
        "QDischarge",
        "Tavg",
        "Tmax",
        "Tmin",
        "IR",
        "chargetime",
        "soh",
    ]

    for column in numeric_columns:
        if column in df.columns:
            df[column] = pd.to_numeric(
                df[column], errors="coerce"
            )

    required = [
        "cycle",
        "QCharge",
        "QDischarge",
        "Tavg",
        "Tmax",
        "Tmin",
        "IR",
        "chargetime",
        "soh",
    ]

    df = df.dropna(subset=required)
    df = df.sort_values("cycle").reset_index(drop=True)

    if df.empty:
        raise HTTPException(
            status_code=422,
            detail="Battery history contains no complete numeric records.",
        )

    return df


@router.get("/batteries")
def list_batteries():
    """List battery IDs available in MongoDB."""

    battery_ids = battery_cycles_collection.distinct("battery_id")
    battery_ids = sorted(
        battery_id for battery_id in battery_ids if battery_id
    )

    return {
        "total_batteries": len(battery_ids),
        "battery_ids": battery_ids,
    }


@router.get("/batteries/{battery_id}/cycles")
def get_battery_cycles(battery_id: str):
    """Return recorded cycle history for a battery."""

    df = get_battery_history(battery_id)

    cycles = []

    for _, row in df.iterrows():
        cycles.append(
            {
                "cycle": float(row["cycle"]),
                "soh": float(row["soh"]),
                "charge_capacity": float(row["QCharge"]),
                "discharge_capacity": float(row["QDischarge"]),
                "temperature_avg": float(row["Tavg"]),
                "internal_resistance": float(row["IR"]),
            }
        )

    return {
        "battery_id": battery_id,
        "total_cycles": len(cycles),
        "cycles": cycles,
    }


@router.get("/batteries/{battery_id}/predict")
def predict_future_soh(
    battery_id: str,
    cycle: float = Query(..., gt=0),
):
    """
    Estimate SoH 20 cycles ahead using the selected cycle
    and earlier recorded battery history.
    """

    df = get_battery_history(battery_id)

    matching = df.index[
        np.isclose(df["cycle"].to_numpy(), cycle)
    ].tolist()

    if not matching:
        raise HTTPException(
            status_code=404,
            detail=f"Cycle {cycle} was not found for battery '{battery_id}'.",
        )

    selected_index = matching[0]

    # Use only records before the selected cycle to construct
    # the historical rolling features.
    previous = df.iloc[:selected_index]

    if len(previous) < 5:
        raise HTTPException(
            status_code=422,
            detail=(
                "At least 5 earlier recorded cycles are required "
                "to calculate the historical prediction features."
            ),
        )

    selected = df.iloc[selected_index]

    previous_soh = previous["soh"]
    previous_capacity = previous["QCharge"]

    feature_values = {
        "cycle": float(selected["cycle"]),
        "charge_capacity": float(selected["QCharge"]),
        "temperature_avg": float(selected["Tavg"]),
        "temperature_max": float(selected["Tmax"]),
        "temperature_min": float(selected["Tmin"]),
        "internal_resistance": float(selected["IR"]),
        "charge_time": float(selected["chargetime"]),
        "soh_previous": float(previous_soh.iloc[-1]),
        "soh_mean_previous_5": float(
            previous_soh.tail(5).mean()
        ),
        "soh_mean_previous_20": float(
            previous_soh.tail(20).mean()
        ),
        "capacity_mean_previous_5": float(
            previous_capacity.tail(5).mean()
        ),
        "capacity_mean_previous_20": float(
            previous_capacity.tail(20).mean()
        ),
    }

    input_df = pd.DataFrame(
        [[feature_values[name] for name in historical_features]],
        columns=historical_features,
    )

    try:
        prediction = float(historical_model.predict(input_df)[0])
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Historical SoH prediction failed: {exc}",
        ) from exc

    if not np.isfinite(prediction):
        raise HTTPException(
            status_code=500,
            detail="The model returned an invalid SoH prediction.",
        )

    return {
        "battery_id": battery_id,
        "selected_cycle": float(selected["cycle"]),
        "target_cycle": float(selected["cycle"] + 20),
        "recorded_soh": float(selected["soh"]),
        "predicted_future_soh": round(prediction, 3),
        "prediction_horizon_cycles": 20,
        "features_used": feature_values,
        "note": (
            "This is a dataset-based estimate for 20 cycles ahead, "
            "not a guaranteed measurement of a real vehicle battery."
        ),
    }
