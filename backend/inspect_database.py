from app.database import db

for name in ["users", "vehicles", "predictions", "fleets", "battery_cycles"]:
    collection = db[name]
    print(f"{name}: {collection.count_documents({})} documents")
