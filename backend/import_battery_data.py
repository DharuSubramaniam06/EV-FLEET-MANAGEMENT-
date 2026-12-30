
import json
from pathlib import Path
from pymongo import MongoClient, ASCENDING
from pymongo.errors import BulkWriteError
from dotenv import load_dotenv
import os

# Load the existing backend .env configuration.
BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

MONGODB_URL = os.getenv("MONGODB_URL")

if not MONGODB_URL:
    raise RuntimeError("MONGODB_URL was not found in backend/.env")

JSON_PATH = BASE_DIR / "data" / "battery_cycle_history.json"

with open(JSON_PATH, "r", encoding="utf-8") as file:
    records = json.load(file)

if not records:
    raise RuntimeError("The battery history JSON is empty.")

# Verify essential fields before importing.
required = {
    "battery_id", "cycle", "QCharge", "QDischarge",
    "Tavg", "Tmax", "Tmin", "IR", "chargetime", "soh"
}

for index, record in enumerate(records):
    missing = required - record.keys()
    if missing:
        raise ValueError(
            f"Record {index} is missing fields: {sorted(missing)}"
        )

    if not record.get("battery_id"):
        raise ValueError(f"Record {index} has no battery_id")

    if record.get("cycle") is None:
        raise ValueError(f"Record {index} has no cycle number")

client = MongoClient(
    MONGODB_URL,
    serverSelectionTimeoutMS=10000
)

try:
    client.admin.command("ping")
    db = client["ev_battery_db"]
    collection = db["battery_cycles"]

    # Enforce one record per battery per cycle.
    collection.create_index(
        [("battery_id", ASCENDING), ("cycle", ASCENDING)],
        unique=True,
        name="unique_battery_cycle"
    )

    # Upsert records: safe to run again without duplicating records.
    from pymongo import UpdateOne

    operations = [
        UpdateOne(
            {
                "battery_id": record["battery_id"],
                "cycle": record["cycle"]
            },
            {"$set": record},
            upsert=True
        )
        for record in records
    ]

    batch_size = 1000
    total_upserted = 0
    total_modified = 0

    for start in range(0, len(operations), batch_size):
        batch = operations[start:start + batch_size]
        result = collection.bulk_write(batch, ordered=False)

        total_upserted += result.upserted_count
        total_modified += result.modified_count

        print(
            f"Processed {min(start + batch_size, len(operations))}"
            f" / {len(operations)} records"
        )

    print("\nImport finished.")
    print("Records in JSON:", len(records))
    print("New records inserted:", total_upserted)
    print("Existing records updated:", total_modified)
    print("Documents in battery_cycles:", collection.count_documents({}))
    print(
        "Unique batteries in MongoDB:",
        len(collection.distinct("battery_id"))
    )

finally:
    client.close()
