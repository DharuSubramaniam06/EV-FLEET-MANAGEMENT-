
import os

from dotenv import load_dotenv
from pymongo import MongoClient, ASCENDING
from pymongo.server_api import ServerApi

# Load environment variables from backend/.env
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(BASE_DIR, ".env"))

MONGODB_URL = os.getenv("MONGODB_URL")

if not MONGODB_URL:
    raise RuntimeError("MONGODB_URL is missing from the backend .env file")

client = MongoClient(
    MONGODB_URL,
    server_api=ServerApi("1"),
    serverSelectionTimeoutMS=5000,
)

db = client["ev_battery_db"]

# Existing collections
users_collection = db["users"]
vehicles_collection = db["vehicles"]
predictions_collection = db["predictions"]
fleets_collection = db["fleets"]

# New historical battery data collection
battery_cycles_collection = db["battery_cycles"]

# Ensure one document per battery and cycle
battery_cycles_collection.create_index(
    [("battery_id", ASCENDING), ("cycle", ASCENDING)],
    unique=True,
    name="unique_battery_cycle",
)

# Existing unique user email index
users_collection.create_index(
    [("email", ASCENDING)],
    unique=True,
)
