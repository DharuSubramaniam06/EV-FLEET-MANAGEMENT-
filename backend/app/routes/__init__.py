
from pathlib import Path
import json

import joblib
import numpy as np
import pandas as pd

from fastapi import APIRouter, HTTPException, Query

from app.database import battery_cycles_collection


router = APIRouter(
    prefix="/battery-history",
    tags=["Battery History"],
)

# backend/app/routes/battery_history.py
# parents[2] points to the backend directory.
BACKEND_DIR = Path(__file__).resolve().parents[2]
MODEL_DIR = BACKEND_DIR / "model"

MODEL_PATH = MODEL_DIR / "historical_soh_model.pkl"
FEATURES_PATH = MODEL_DIR / "historical_soh_features.json"

# Keep the existing trained model unchanged.
if not MODEL_PATH.exists():
    raise RuntimeError(f"Historical model not found: {MODEL_PATH}")

if not FEATURES_PATH.exists():
    raise RuntimeError(f"Historical feature file not found: {FEATURES_PATH}")

model = joblib.load(MODEL_PATH)

with open(FEATURES_PATH, "r", encoding="utf-8") as file:
    feature_config = json.load(file)

# Support either a plain feature list or a JSON object containing a list.
if isinstance(feature_config, list):
    MODEL_FEATURES = feature_config
elif isinstance(feature_config, dict):
    MODEL_FEATURES = (
        feature_config.get("features")
        or feature_config.get("feature_names")
        or feature_config.get("input_features")
    )
else:
    MODEL_FEATURES = None

if not isinstance(MODEL_FEATURES, list) or not MODEL_FEATURES:
    raise RuntimeError(
        "Could not read the expected feature list from "
        "historical_soh_features.json"
    )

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

if MODEL_FEATURES != EXPECTED_FEATURES:
    raise RuntimeError(
        "The saved model feature order does not match the expected "
        f"feature definition.\nSaved: {MODEL_FEATURES}\n"
        f"Expected: {EXPECTED_FEATURES}"
    )


def get_battery_history(battery_id: str) -> pd.DataFrame:
    """Load one battery's history in cycle order."""

    cursor = battery_cycles_collection.find(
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

    rows = list(cursor)

    if not rows:
        raise HTTPException(
            status_code=404,
            detail=f"No history found for battery '{battery_id}'.",
        )

    history = pd.DataFrame(rows)

    required_fields = [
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

    missing_fields = [
        field for field in required_fields
        if field not in history.columns
    ]

    if missing_fields:
        raise HTTPException(
            status_code=500,
            detail=f"Database records are missing fields: {missing_fields}",
        )

    for field in required_fields:
        history[field] = pd.to_numeric(
            history[field], errors="coerce"
        )

    history = history.replace([np.inf, -np.inf], np.nan)
    history = history.dropna(subset=required_fields)
    history = history.sort_values("cycle").reset_index(drop=True)

    if history.empty:
        raise HTTPException(
            status_code=422,
            detail="The battery has no complete usable cycle records.",
        )

    return history


@router.get("/batteries")
def list_batteries():
    """List battery IDs available in MongoDB."""

    battery_ids = battery_cycles_collection.distinct("battery_id")

    return {
        "total_batteries": len(battery_ids),
        "batteries": sorted(battery_ids),
    }


@router.get("/batteries/{battery_id}/cycles")
def list_battery_cycles(battery_id: str):
    """Return the recorded cycle numbers and current SoH values."""

    history = get_battery_history(battery_id)

    cycles = []

    for _, row in history.iterrows():
        cycles.append({
            "cycle": float(row["cycle"]),
            "soh": float(row["soh"]),
            "charge_capacity": float(row["QCharge"]),
            "discharge_capacity": float(row["QDischarge"]),
        })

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
    Predict SoH 20 cycles ahead for a selected recorded cycle.

    All historical features are computed using the selected cycle
    and earlier records from the same battery only.
    """

    history = get_battery_history(battery_id)

    matching = history.index[history["cycle"] == cycle].tolist()

    if not matching:
        raise HTTPException(
            status_code=404,
            detail=(
                f"Cycle {cycle} was not found for battery "
                f"'{battery_id}'."
            ),
        )

    selected_index = matching[0]
    current = history.iloc[selected_index]

    # Only earlier rows from this same battery are used.
    previous = history.iloc[:selected_index]

    # The training pipeline used rolling windows that exclude
    # the current cycle, with minimum observation requirements.
    previous_soh = previous["soh"]
    previous_capacity = previous["QCharge"]

    if previous_soh.notna().sum() < 5:
        raise HTTPException(
            status_code=422,
            detail=(
                "Not enough previous cycles to calculate reliable "
                "historical features. Select a later cycle."
            ),
        )

    soh_previous = float(previous_soh.iloc[-1])

    soh_mean_previous_5 = previous_soh.tail(5).mean()
    soh_mean_previous_20 = previous_soh.tail(20).mean()

    capacity_mean_previous_5 = previous_capacity.tail(5).mean()
    capacity_mean_previous_20 = previous_capacity.tail(20).mean()

    feature_values = {
        "cycle": float(current["cycle"]),
        "charge_capacity": float(current["QCharge"]),
        "temperature_avg": float(current["Tavg"]),
        "temperature_max": float(current["Tmax"]),
        "temperature_min": float(current["Tmin"]),
        "internal_resistance": float(current["IR"]),
        "charge_time": float(current["chargetime"]),
        "soh_previous": soh_previous,
        "soh_mean_previous_5": float(soh_mean_previous_5),
        "soh_mean_previous_20": float(soh_mean_previous_20),
        "capacity_mean_previous_5": float(capacity_mean_previous_5),
        "capacity_mean_previous_20": float(capacity_mean_previous_20),
    }

    # Preserve the exact feature order used during training.
    model_input = pd.DataFrame(
        [[feature_values[name] for name in MODEL_FEATURES]],
        columns=MODEL_FEATURES,
    )

    try:
        predicted_soh = float(model.predict(model_input)[0])
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Historical SoH prediction failed: {str(exc)}",
        ) from exc

    # Dataset-derived SoH is relative capacity, not a guaranteed
    # real-world battery-health measurement.
    return {
        "battery_id": battery_id,
        "selected_cycle": float(current["cycle"]),
        "prediction_horizon_cycles": 20,
        "target_cycle": float(current["cycle"]) + 20,
        "current_recorded_soh": float(current["soh"]),
        "predicted_future_soh": predicted_soh,
        "features_used": feature_values,
        "note": (
            "Prediction uses the saved historical model and "
            "recorded history for this battery. The target is "
            "20 cycles ahead; this is an estimate, not a guarantee."
        ),
    }
