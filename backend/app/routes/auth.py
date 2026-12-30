
import os
import re
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from pydantic import BaseModel, EmailStr, Field

from app.database import db


# =========================================================
# ROUTER AND DATABASE
# =========================================================

router = APIRouter(prefix="/auth", tags=["Authentication"])

users_collection = db["users"]
companies_collection = db["companies"]
vehicles_collection = db["vehicles"]
predictions_collection = db["predictions"]
battery_cycles_collection = db["battery_cycles"]

JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")

if not JWT_SECRET_KEY:
    raise RuntimeError(
        "JWT_SECRET_KEY is missing. Add it to backend/.env "
        "and restart the backend."
    )

JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = 60 * 24

security = HTTPBearer(auto_error=False)


# =========================================================
# UTILITIES
# =========================================================

def normalize_brand(value: str) -> str:
    return re.sub(
        r"[^a-z0-9]",
        "",
        (value or "").lower().strip(),
    )


def serialize_document(document: Optional[dict]) -> Optional[dict]:
    """Convert MongoDB values into JSON-compatible values."""
    if document is None:
        return None

    result = {}

    for key, value in document.items():
        if key == "_id":
            result["id"] = str(value)
        elif isinstance(value, ObjectId):
            result[key] = str(value)
        elif isinstance(value, datetime):
            result[key] = value.isoformat()
        else:
            result[key] = value

    return result


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)

    hashed = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        310000,
    ).hex()

    return f"{salt}${hashed}"


def verify_password(password: str, stored_password: str) -> bool:
    try:
        salt, stored_hash = stored_password.split("$", 1)

        calculated_hash = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt.encode("utf-8"),
            310000,
        ).hex()

        return secrets.compare_digest(calculated_hash, stored_hash)

    except (ValueError, AttributeError):
        return False


def create_access_token(user: dict) -> str:
    now = datetime.now(timezone.utc)

    payload = {
        "sub": str(user["_id"]),
        "role": user["role"],
        "iat": now,
        "exp": now + timedelta(minutes=ACCESS_TOKEN_MINUTES),
    }

    return jwt.encode(
        payload,
        JWT_SECRET_KEY,
        algorithm=JWT_ALGORITHM,
    )


def find_user_by_email(email: str):
    return users_collection.find_one(
        {"email": email.lower().strip()}
    )


def get_user_vehicle(user: dict):
    """Find the vehicle registered to the authenticated vehicle owner."""
    if user.get("role") != "vehicle_user":
        return None

    return vehicles_collection.find_one(
        {"user_id": user["_id"]}
    )


def account_response(user: dict, token: Optional[str] = None):
    """Build the response returned after signup, login, or account lookup."""
    vehicle = get_user_vehicle(user)

    response = {
        "user_id": str(user["_id"]),
        "role": user.get("role"),
        "name": user.get("name", ""),
        "email": user.get("email", ""),
        "company_id": (
            str(user["company_id"])
            if user.get("company_id")
            else None
        ),
        "company_name": user.get("company_name"),
        "vehicle_id": str(vehicle["_id"]) if vehicle else None,
        # Retained only for compatibility with existing clients.
        # It is not required to register or make predictions.
        "vehicle": serialize_document(vehicle),
    }

    if token:
        response["access_token"] = token
        response["token_type"] = "bearer"

    return response


def find_company_for_brand(brand: str):
    """Match a vehicle brand to an active registered company."""
    normalized = normalize_brand(brand)

    if not normalized:
        return None

    for company in companies_collection.find({"status": "active"}):
        company_brand = (
            company.get("normalized_brand")
            or normalize_brand(company.get("company_name", ""))
        )

        if company_brand == normalized:
            return company

    return None


def associate_unlinked_vehicles(company: dict) -> int:
    """
    Associate unlinked vehicles whose brand matches the company name.

    This preserves the existing project behavior. Brand matching is
    a convenience for fleet grouping, not proof of vehicle ownership.
    """
    company_id = company["_id"]
    company_name = company.get("company_name", "")

    normalized_brand = (
        company.get("normalized_brand")
        or normalize_brand(company_name)
    )

    if not normalized_brand:
        return 0

    unlinked = vehicles_collection.find({
        "$or": [
            {"company_id": None},
            {"company_id": {"$exists": False}},
        ]
    })

    updated_count = 0

    for vehicle in unlinked:
        vehicle_brand = normalize_brand(
            vehicle.get("vehicle_brand", "")
        )

        if vehicle_brand != normalized_brand:
            continue

        result = vehicles_collection.update_one(
            {
                "_id": vehicle["_id"],
                "$or": [
                    {"company_id": None},
                    {"company_id": {"$exists": False}},
                ],
            },
            {
                "$set": {
                    "company_id": company_id,
                    "company_name": company_name,
                }
            },
        )

        updated_count += result.modified_count

    return updated_count


def latest_battery_record(battery_id: Optional[str]):
    """
    Retrieve the latest cycle record when a legacy Battery ID exists.
    A missing Battery ID does not prevent dashboard access.
    """
    if not battery_id:
        return None

    record = battery_cycles_collection.find_one(
        {"battery_id": battery_id},
        sort=[("cycle", -1)],
    )

    return serialize_document(record)


def latest_prediction(vehicle_id=None, battery_id=None):
    """
    Retrieve the latest prediction for a vehicle.

    Prefer vehicle_id. The battery_id lookup is only a compatibility
    fallback for older prediction records without vehicle_id.
    """
    if vehicle_id is not None:
        record = predictions_collection.find_one(
            {
                "$or": [
                    {"vehicle_id": vehicle_id},
                    {"vehicle_id": str(vehicle_id)},
                ]
            },
            sort=[
                ("created_at", -1),
                ("timestamp", -1),
            ],
        )

        if record:
            return serialize_document(record)

    if battery_id:
        record = predictions_collection.find_one(
            {
                "$or": [
                    {"battery_id": battery_id},
                    {"batteryId": battery_id},
                ],
                "vehicle_id": {"$exists": False},
            },
            sort=[
                ("created_at", -1),
                ("timestamp", -1),
            ],
        )

        if record:
            return serialize_document(record)

    return None


def vehicle_prediction_history(
    vehicle: dict,
    limit: int = 100,
):
    """
    Retrieve prediction history for one registered vehicle.

    New records are matched using the internal vehicle_id.
    Legacy records with no vehicle_id can be matched by Battery ID.
    """
    vehicle_id = vehicle["_id"]

    conditions = [
        {"vehicle_id": vehicle_id},
        {"vehicle_id": str(vehicle_id)},
    ]

    # Legacy compatibility only: never use this fallback for new records.
    battery_id = vehicle.get("battery_id")

    if battery_id:
        conditions.append({
            "$and": [
                {
                    "$or": [
                        {"battery_id": battery_id},
                        {"batteryId": battery_id},
                    ]
                },
                {"vehicle_id": {"$exists": False}},
            ]
        })

    records = predictions_collection.find(
        {"$or": conditions}
    ).sort([
        ("created_at", -1),
        ("timestamp", -1),
    ]).limit(limit)

    return [
        serialize_document(record)
        for record in records
    ]


def get_record_sort_value(record: dict) -> float:
    """Return a safe timestamp for sorting mixed legacy records."""
    value = record.get("created_at") or record.get("timestamp")

    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)

        return value.timestamp()

    if isinstance(value, (int, float)):
        return float(value)

    if isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(
                value.replace("Z", "+00:00")
            )

            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=timezone.utc)

            return parsed.timestamp()

        except ValueError:
            return 0.0

    return 0.0


# =========================================================
# REQUEST MODELS
# =========================================================

class CompanySignup(BaseModel):
    company_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class UserSignup(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    phone: Optional[str] = Field(default=None, max_length=25)
    vehicle_brand: str = Field(min_length=1, max_length=100)
    vehicle_model: str = Field(min_length=1, max_length=100)
    registration_number: str = Field(min_length=2, max_length=40)

    # Optional legacy field. Users do not need to provide this.
    battery_id: Optional[str] = Field(default=None, max_length=100)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


# =========================================================
# AUTHENTICATION AND AUTHORIZATION
# =========================================================

def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(
        security
    ),
):
    if credentials is None:
        raise HTTPException(
            status_code=401,
            detail="Please log in to continue.",
        )

    try:
        payload = jwt.decode(
            credentials.credentials,
            JWT_SECRET_KEY,
            algorithms=[JWT_ALGORITHM],
        )

        user_id = payload.get("sub")

        if not user_id:
            raise HTTPException(
                status_code=401,
                detail="Invalid access token.",
            )

        user = users_collection.find_one({
            "_id": ObjectId(user_id)
        })

    except (JWTError, ValueError):
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired access token.",
        )

    if not user:
        raise HTTPException(
            status_code=401,
            detail="Account not found.",
        )

    return user


def require_role(expected_role: str):
    def role_checker(
        current_user: dict = Depends(get_current_user),
    ):
        if current_user.get("role") != expected_role:
            raise HTTPException(
                status_code=403,
                detail="You do not have permission to access this page.",
            )

        return current_user

    return role_checker


# =========================================================
# COMPANY ADMIN SIGNUP
# =========================================================

@router.post("/signup/admin", status_code=201)
def signup_company_admin(data: CompanySignup):
    email = data.email.lower().strip()
    company_name = data.company_name.strip()
    normalized_brand = normalize_brand(company_name)

    if find_user_by_email(email):
        raise HTTPException(
            status_code=409,
            detail="This email is already registered.",
        )

    if not normalized_brand:
        raise HTTPException(
            status_code=400,
            detail="Please provide a valid company name.",
        )

    if companies_collection.find_one({
        "normalized_brand": normalized_brand
    }):
        raise HTTPException(
            status_code=409,
            detail="A company with this brand is already registered.",
        )

    now = datetime.now(timezone.utc)

    company = {
        "company_name": company_name,
        "normalized_brand": normalized_brand,
        "admin_email": email,
        "status": "active",
        "created_at": now,
    }

    company_id = companies_collection.insert_one(
        company
    ).inserted_id

    admin = {
        "name": company_name,
        "email": email,
        "password_hash": hash_password(data.password),
        "role": "company_admin",
        "company_id": company_id,
        "company_name": company_name,
        "created_at": now,
    }

    try:
        admin["_id"] = users_collection.insert_one(
            admin
        ).inserted_id

    except Exception:
        companies_collection.delete_one({"_id": company_id})
        raise

    associate_unlinked_vehicles(company)

    return {
        "message": (
            "Company administrator account created successfully."
        ),
        **account_response(
            admin,
            create_access_token(admin),
        ),
    }


# =========================================================
# EV OWNER SIGNUP
# =========================================================

@router.post("/signup/user", status_code=201)
def signup_vehicle_user(data: UserSignup):
    email = data.email.lower().strip()
    registration = data.registration_number.strip().upper()
    brand = data.vehicle_brand.strip()

    if find_user_by_email(email):
        raise HTTPException(
            status_code=409,
            detail="This email is already registered.",
        )

    if vehicles_collection.find_one({
        "registration_number": registration
    }):
        raise HTTPException(
            status_code=409,
            detail=(
                "This vehicle registration number is already registered."
            ),
        )

    company = find_company_for_brand(brand)
    now = datetime.now(timezone.utc)

    user = {
        "name": data.name.strip(),
        "email": email,
        "phone": data.phone.strip() if data.phone else None,
        "password_hash": hash_password(data.password),
        "role": "vehicle_user",
        "created_at": now,
    }

    user_id = users_collection.insert_one(user).inserted_id
    user["_id"] = user_id

    vehicle = {
        "user_id": user_id,
        "vehicle_brand": brand,
        "vehicle_model": data.vehicle_model.strip(),
        "registration_number": registration,
        # Optional legacy field; not needed for predictions.
        "battery_id": (
            data.battery_id.strip()
            if data.battery_id and data.battery_id.strip()
            else None
        ),
        "company_id": company["_id"] if company else None,
        "company_name": (
            company["company_name"] if company else None
        ),
        "created_at": now,
    }

    try:
        vehicle_id = vehicles_collection.insert_one(
            vehicle
        ).inserted_id
        vehicle["_id"] = vehicle_id

    except Exception:
        users_collection.delete_one({"_id": user_id})
        raise

    return {
        "message": "Your account was created successfully.",
        **account_response(
            user,
            create_access_token(user),
        ),
        "company_match": (
            company["company_name"] if company else None
        ),
    }


# =========================================================
# LOGIN AND CURRENT ACCOUNT
# =========================================================

@router.post("/login")
def login(data: LoginRequest):
    user = find_user_by_email(data.email)

    if not user or not verify_password(
        data.password,
        user.get("password_hash", ""),
    ):
        raise HTTPException(
            status_code=401,
            detail="Incorrect email or password.",
        )

    return {
        "message": "Login successful.",
        **account_response(
            user,
            create_access_token(user),
        ),
    }


@router.get("/me")
def get_me(
    current_user: dict = Depends(get_current_user),
):
    return account_response(current_user)


# =========================================================
# EV OWNER DASHBOARD
# =========================================================

@router.get("/vehicle/dashboard")
def vehicle_dashboard(
    current_user: dict = Depends(
        require_role("vehicle_user")
    ),
):
    vehicle = get_user_vehicle(current_user)

    if not vehicle:
        return {
            "user": {
                "name": current_user.get("name"),
                "email": current_user["email"],
            },
            "vehicle": None,
            "latest_battery_record": None,
            "latest_prediction": None,
        }

    return {
        "user": {
            "name": current_user.get("name"),
            "email": current_user["email"],
        },
        "vehicle": serialize_document(vehicle),
        "latest_battery_record": latest_battery_record(
            vehicle.get("battery_id")
        ),
        "latest_prediction": latest_prediction(
            vehicle_id=vehicle["_id"],
            battery_id=vehicle.get("battery_id"),
        ),
    }


@router.get("/vehicle/history")
def vehicle_history(
    limit: int = Query(default=100, ge=1, le=500),
    current_user: dict = Depends(
        require_role("vehicle_user")
    ),
):
    vehicle = get_user_vehicle(current_user)

    if not vehicle:
        raise HTTPException(
            status_code=404,
            detail="No registered vehicle was found for this account.",
        )

    history = vehicle_prediction_history(
        vehicle,
        limit,
    )

    return {
        "vehicle": serialize_document(vehicle),
        "count": len(history),
        "history": history,
    }


# =========================================================
# COMPANY FLEET DASHBOARD
# =========================================================

@router.get("/fleet/dashboard")
def company_dashboard(
    current_admin: dict = Depends(
        require_role("company_admin")
    ),
):
    company_id = current_admin.get("company_id")

    if not company_id:
        raise HTTPException(
            status_code=400,
            detail="Company account is not configured.",
        )

    company = companies_collection.find_one({
        "_id": company_id
    })

    if not company:
        raise HTTPException(
            status_code=404,
            detail=(
                "The company associated with this admin account "
                "was not found."
            ),
        )

    company_name = company.get(
        "company_name",
        current_admin.get("company_name", ""),
    )

    associate_unlinked_vehicles(company)

    vehicles = list(
        vehicles_collection.find({
            "company_id": company_id
        }).sort("created_at", -1)
    )

    result = []

    for vehicle in vehicles:
        result.append({
            "vehicle": serialize_document(vehicle),
            "latest_battery_record": latest_battery_record(
                vehicle.get("battery_id")
            ),
            "latest_prediction": latest_prediction(
                vehicle_id=vehicle["_id"],
                battery_id=vehicle.get("battery_id"),
            ),
        })

    return {
        "company_name": company_name,
        "vehicle_count": len(result),
        "vehicles": result,
    }


@router.get("/fleet/history")
def fleet_history(
    limit: int = Query(default=200, ge=1, le=1000),
    current_admin: dict = Depends(
        require_role("company_admin")
    ),
):
    company_id = current_admin.get("company_id")

    if not company_id:
        raise HTTPException(
            status_code=400,
            detail="Company account is not configured.",
        )

    company = companies_collection.find_one({
        "_id": company_id
    })

    if not company:
        raise HTTPException(
            status_code=404,
            detail="Company account was not found.",
        )

    associate_unlinked_vehicles(company)

    vehicles = list(
        vehicles_collection.find({
            "company_id": company_id
        })
    )

    history = []

    for vehicle in vehicles:
        vehicle_records = vehicle_prediction_history(
            vehicle,
            limit,
        )

        for record in vehicle_records:
            record["vehicle"] = {
                "id": str(vehicle["_id"]),
                "vehicle_brand": vehicle.get("vehicle_brand"),
                "vehicle_model": vehicle.get("vehicle_model"),
                "registration_number": vehicle.get(
                    "registration_number"
                ),
            }

            history.append(record)

    history.sort(
        key=get_record_sort_value,
        reverse=True,
    )

    history = history[:limit]

    return {
        "company_name": company.get(
            "company_name",
            current_admin.get("company_name"),
        ),
        "count": len(history),
        "history": history,
    }
