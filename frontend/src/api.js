
const API_BASE_URL = "http://127.0.0.1:8000";
const SESSION_KEY = "batteryIQSession";

function getToken() {
  try {
    const session = JSON.parse(
      localStorage.getItem(SESSION_KEY) || "null"
    );
    return session?.token || session?.access_token || null;
  } catch {
    return null;
  }
}

async function requestJSON(url, options = {}, authenticated = false) {
  const headers = { ...(options.headers || {}) };

  if (options.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  if (authenticated) {
    const token = getToken();

    if (!token) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    headers.Authorization = `Bearer ${token}`;
  }

  let response;

  try {
    response = await fetch(url, { ...options, headers });
  } catch {
    throw new Error(
      "Cannot connect to BATTERYIQ. Make sure the FastAPI backend is running on port 8000."
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message =
      typeof data.detail === "string"
        ? data.detail
        : `Request failed (${response.status}).`;

    if (response.status === 401) {
      throw new Error("Your session is invalid or expired. Please sign in again.");
    }

    throw new Error(message);
  }

  return data;
}

export async function checkBackendHealth() {
  return requestJSON(`${API_BASE_URL}/health`);
}

export async function getBatteries() {
  return requestJSON(`${API_BASE_URL}/battery-history/batteries`);
}

export async function getBatteryCycles(batteryId) {
  return requestJSON(
    `${API_BASE_URL}/battery-history/batteries/${encodeURIComponent(
      batteryId
    )}/cycles`
  );
}

export async function predictFutureSOH(batteryId, cycle) {
  const params = new URLSearchParams({ cycle: String(cycle) });

  return requestJSON(
    `${API_BASE_URL}/battery-history/batteries/${encodeURIComponent(
      batteryId
    )}/predict?${params}`
  );
}

function buildSevenFeaturePayload(values) {
  return {
    cycle: Number(values.cycle),
    charge_capacity: Number(values.charge_capacity),
    temperature_avg: Number(values.temperature_avg),
    temperature_max: Number(values.temperature_max),
    temperature_min: Number(values.temperature_min),
    internal_resistance: Number(values.internal_resistance),
    charge_time: Number(values.charge_time),
  };
}

export async function predictCurrentSOH7(values) {
  return requestJSON(
    `${API_BASE_URL}/predict-current-soh-7`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildSevenFeaturePayload(values)),
    },
    true
  );
}

export async function predictFutureSOH7(values) {
  return requestJSON(
    `${API_BASE_URL}/predict-future-soh-7`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildSevenFeaturePayload(values)),
    },
    true
  );
}

export async function getSevenFeatureModelInfo() {
  return requestJSON(`${API_BASE_URL}/seven-feature-model-info`);
}

export async function getVehiclePredictionHistory(limit = 100) {
  return requestJSON(
    `${API_BASE_URL}/auth/vehicle/history?limit=${limit}`,
    {},
    true
  );
}

export async function getFleetPredictionHistory(limit = 200) {
  return requestJSON(
    `${API_BASE_URL}/auth/fleet/history?limit=${limit}`,
    {},
    true
  );
}
