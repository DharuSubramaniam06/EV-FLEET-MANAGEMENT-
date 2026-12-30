
import json
from pathlib import Path

data_dir = Path(__file__).resolve().parent / "data"

history_path = data_dir / "battery_cycle_history.json"
report_path = data_dir / "battery_extraction_report.json"

with open(history_path, "r", encoding="utf-8") as f:
    records = json.load(f)

with open(report_path, "r", encoding="utf-8") as f:
    report = json.load(f)

print("Total cycle records:", len(records))
print("Batteries in report:", len(report))

if records:
    print("\nFirst cycle record:")
    print(json.dumps(records[0], indent=2))

    battery_ids = {
        record.get("battery_id") for record in records
    }
    print("\nUnique batteries in history:", len(battery_ids))

    required_fields = [
        "battery_id", "cycle", "QCharge", "QDischarge",
        "Tavg", "Tmax", "Tmin", "IR", "chargetime", "soh"
    ]

    missing = [
        field for field in required_fields
        if field not in records[0]
    ]

    print("Missing required fields:", missing)
else:
    print("ERROR: The history file is empty.")
