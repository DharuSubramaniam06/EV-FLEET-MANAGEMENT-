
from dotenv import load_dotenv
from pymongo import MongoClient
import os

load_dotenv()

url = os.getenv("MONGODB_URL")

if not url:
    print("MONGODB_URL is missing from .env")
else:
    client = MongoClient(url, serverSelectionTimeoutMS=5000)

    try:
        client.admin.command("ping")
        print("MongoDB connected successfully!")
    except Exception as e:
        print("MongoDB connection failed:", e)
    finally:
        client.close()
