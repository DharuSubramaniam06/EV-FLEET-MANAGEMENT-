
import { useCallback, useEffect, useState } from "react";
import App from "./App";
import "./FleetPortal.css";

const API = "http://127.0.0.1:8000";
const SESSION_KEY = "batteryIQSession";

const EV_COMPANIES = [
  "Tata Motors",
  "Mahindra",
  "MG Motor",
  "Hyundai",
  "Kia",
  "BYD",
];

const emptyUserForm = {
  name: "",
  email: "",
  password: "",
  phone: "",
  vehicle_brand: "",
  vehicle_model: "",
  registration_number: "",
};

const emptyAdminForm = {
  company_name: "",
  email: "",
  password: "",
};

const emptyLoginForm = {
  email: "",
  password: "",
};

/* ---------------- API HELPERS ---------------- */

async function apiRequest(path, options = {}, token = null) {
  const headers = { ...(options.headers || {}) };

  if (options.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;

  try {
    response = await fetch(`${API}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      "Cannot connect to BATTERYIQ. Make sure the FastAPI backend is running on port 8000."
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const detail = data?.detail;

    throw new Error(
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail
              .map((item) => item.msg || "Invalid input")
              .join(", ")
          : `Request failed (${response.status}). Please try again.`
    );
  }

  return data;
}

function normalizeSession(data) {
  const session = {
    ...data,
    token: data?.token || data?.access_token || "",
    role: data?.role || "",
    name:
      data?.name ||
      data?.full_name ||
      data?.username ||
      "",
    email: data?.email || "",
    company_name: data?.company_name || "",
  };

  // Older sessions may contain these fields.
  // They are no longer required by the frontend.
  delete session.battery_id;
  delete session.batteryId;

  return session;
}

/* ---------------- REUSABLE FORM COMPONENTS ---------------- */

function Field({ label, ...props }) {
  return (
    <label className="portal-field">
      <span>{label}</span>
      <input {...props} />
    </label>
  );
}

function CompanySelect({ label, value, onChange }) {
  return (
    <label className="portal-field">
      <span>{label}</span>

      <select
        required
        value={value}
        onChange={onChange}
      >
        <option value="">Select an EV company</option>

        {EV_COMPANIES.map((company) => (
          <option key={company} value={company}>
            {company}
          </option>
        ))}
      </select>
    </label>
  );
}

/* ---------------- AUTHENTICATION PAGE ---------------- */

function AuthPage({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [accountType, setAccountType] = useState("user");

  const [userForm, setUserForm] = useState(emptyUserForm);
  const [adminForm, setAdminForm] = useState(emptyAdminForm);
  const [loginForm, setLoginForm] = useState(emptyLoginForm);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function updateForm(setter, key, value) {
    setter((previous) => ({
      ...previous,
      [key]: value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();

    if (busy) return;

    setBusy(true);
    setError("");

    try {
      let path;
      let body;

      if (mode === "login") {
        path = "/auth/login";
        body = loginForm;
      } else if (accountType === "admin") {
        path = "/auth/signup/admin";
        body = adminForm;
      } else {
        path = "/auth/signup/user";
        body = userForm;
      }

      const data = await apiRequest(path, {
        method: "POST",
        body: JSON.stringify(body),
      });

      if (!data?.access_token || !data?.role) {
        throw new Error(
          "The authentication response is missing the access token or account role."
        );
      }

      await onLogin(data);
    } catch (err) {
      setError(
        err.message || "Unable to complete your request."
      );
    } finally {
      setBusy(false);
    }
  }

  function switchMode() {
    setMode((previous) =>
      previous === "login" ? "signup" : "login"
    );
    setError("");
  }

  return (
    <main className="portal-page">
      <header className="portal-brand">
        <div className="brand-symbol">B</div>

        <div>
          <h1>
            BATTERY<span>IQ</span>
          </h1>
          <p>EV Battery Intelligence Platform</p>
        </div>
      </header>

      <section className="auth-card">
        <div className="eyebrow">WELCOME TO BATTERYIQ</div>

        <h2>
          {mode === "login"
            ? "Welcome back."
            : "Create your account."}
        </h2>

        <p className="muted">
          {mode === "login"
            ? "Sign in to access your battery intelligence dashboard."
            : "Join as an EV owner or a company fleet administrator."}
        </p>

        {mode === "signup" && (
          <div className="account-toggle">
            <button
              type="button"
              className={
                accountType === "user" ? "selected" : ""
              }
              onClick={() => {
                setAccountType("user");
                setError("");
              }}
            >
              EV Owner
            </button>

            <button
              type="button"
              className={
                accountType === "admin" ? "selected" : ""
              }
              onClick={() => {
                setAccountType("admin");
                setError("");
              }}
            >
              Fleet Admin
            </button>
          </div>
        )}

        <form
          className="portal-form"
          onSubmit={handleSubmit}
        >
          {mode === "login" ? (
            <>
              <Field
                label="Email address"
                type="email"
                autoComplete="email"
                required
                value={loginForm.email}
                onChange={(event) =>
                  updateForm(
                    setLoginForm,
                    "email",
                    event.target.value
                  )
                }
                placeholder="you@example.com"
              />

              <Field
                label="Password"
                type="password"
                autoComplete="current-password"
                required
                value={loginForm.password}
                onChange={(event) =>
                  updateForm(
                    setLoginForm,
                    "password",
                    event.target.value
                  )
                }
                placeholder="Enter your password"
              />
            </>
          ) : accountType === "admin" ? (
            <>
              <CompanySelect
                label="Company / EV brand"
                value={adminForm.company_name}
                onChange={(event) =>
                  updateForm(
                    setAdminForm,
                    "company_name",
                    event.target.value
                  )
                }
              />

              <Field
                label="Company admin email"
                type="email"
                autoComplete="email"
                required
                value={adminForm.email}
                onChange={(event) =>
                  updateForm(
                    setAdminForm,
                    "email",
                    event.target.value
                  )
                }
                placeholder="admin@company.com"
              />

              <Field
                label="Password (minimum 8 characters)"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={adminForm.password}
                onChange={(event) =>
                  updateForm(
                    setAdminForm,
                    "password",
                    event.target.value
                  )
                }
                placeholder="Create a password"
              />

              <p className="form-note">
                Your dashboard displays vehicles associated
                with your company when matching records are
                available.
              </p>
            </>
          ) : (
            <>
              <Field
                label="Full name"
                autoComplete="name"
                required
                value={userForm.name}
                onChange={(event) =>
                  updateForm(
                    setUserForm,
                    "name",
                    event.target.value
                  )
                }
                placeholder="Your name"
              />

              <Field
                label="Email address"
                type="email"
                autoComplete="email"
                required
                value={userForm.email}
                onChange={(event) =>
                  updateForm(
                    setUserForm,
                    "email",
                    event.target.value
                  )
                }
                placeholder="you@example.com"
              />

              <Field
                label="Password (minimum 8 characters)"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={userForm.password}
                onChange={(event) =>
                  updateForm(
                    setUserForm,
                    "password",
                    event.target.value
                  )
                }
                placeholder="Create a password"
              />

              <Field
                label="Phone number (optional)"
                type="tel"
                autoComplete="tel"
                value={userForm.phone}
                onChange={(event) =>
                  updateForm(
                    setUserForm,
                    "phone",
                    event.target.value
                  )
                }
                placeholder="Your phone number"
              />

              <CompanySelect
                label="Vehicle company / brand"
                value={userForm.vehicle_brand}
                onChange={(event) =>
                  updateForm(
                    setUserForm,
                    "vehicle_brand",
                    event.target.value
                  )
                }
              />

              <Field
                label="Vehicle model"
                required
                value={userForm.vehicle_model}
                onChange={(event) =>
                  updateForm(
                    setUserForm,
                    "vehicle_model",
                    event.target.value
                  )
                }
                placeholder="Enter your EV model"
              />

              <Field
                label="Vehicle registration number"
                required
                value={userForm.registration_number}
                onChange={(event) =>
                  updateForm(
                    setUserForm,
                    "registration_number",
                    event.target.value
                  )
                }
                placeholder="e.g. TN00AB1234"
              />

              <p className="form-note">
                Your vehicle will be linked to your account.
                Battery ID is not required for registration.
              </p>
            </>
          )}

          {error && (
            <div
              className="alert error-alert"
              role="alert"
            >
              {error}
            </div>
          )}

          <button
            className="primary-button"
            type="submit"
            disabled={busy}
          >
            {busy
              ? "Please wait…"
              : mode === "login"
                ? "Sign in"
                : "Create account"}
          </button>
        </form>

        <div className="auth-switch">
          {mode === "login"
            ? "New to BATTERYIQ?"
            : "Already registered?"}{" "}

          <button
            type="button"
            onClick={switchMode}
          >
            {mode === "login"
              ? "Create an account"
              : "Sign in"}
          </button>
        </div>
      </section>

      <footer className="portal-footer">
        Battery intelligence for a smarter electric future.
      </footer>
    </main>
  );
}

/* ---------------- SHARED DISPLAY HELPERS ---------------- */

function MetricCard({ label, value, detail }) {
  return (
    <article className="metric-card">
      <span>{label}</span>
      <strong>{value ?? "—"}</strong>
      {detail && <small>{detail}</small>}
    </article>
  );
}

function getValue(record, keys) {
  if (!record || typeof record !== "object") {
    return null;
  }

  for (const key of keys) {
    const value = record[key];

    if (
      value !== undefined &&
      value !== null &&
      value !== ""
    ) {
      return value;
    }
  }

  return null;
}

function formatMetric(value, suffix = "") {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return "—";
  }

  const numeric = Number(value);

  return Number.isFinite(numeric)
    ? `${numeric.toFixed(1)}${suffix}`
    : `${value}${suffix}`;
}

function formatDate(value) {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString();
}

function getSoH(record) {
  return getValue(record, [
    "predicted_soh",
    "predicted_future_soh",
    "soh",
    "SOH",
    "state_of_health",
  ]);
}

function getRUL(record) {
  return getValue(record, [
    "rul",
    "RUL",
    "remaining_useful_life",
  ]);
}

function getPredictionDate(record) {
  return getValue(record, [
    "created_at",
    "timestamp",
    "prediction_date",
    "predicted_at",
  ]);
}

/* ---------------- LATEST PREDICTION ---------------- */

function PredictionDetails({ prediction }) {
  const fields = [
    {
      label: "State of Health",
      keys: [
        "predicted_soh",
        "predicted_future_soh",
        "soh",
        "SOH",
        "state_of_health",
      ],
      suffix: "%",
    },
    {
      label: "Degradation",
      keys: [
        "degradation",
        "degradation_percentage",
        "degradation_percent",
      ],
      suffix: "%",
    },
    {
      label: "Remaining Useful Life",
      keys: [
        "rul",
        "RUL",
        "remaining_useful_life",
      ],
      suffix: "",
    },
  ];

  const hasPrediction =
    prediction &&
    Object.keys(prediction).length > 0;

  const predictionDate = getPredictionDate(prediction);

  const modelName = getValue(prediction, [
    "model_name",
    "model",
  ]);

  const status =
    getValue(prediction, [
      "health_status",
      "battery_status",
      "status",
      "classification",
      "health_classification",
    ]) || "Prediction available";

  return (
    <section className="prediction-section">
      <div className="prediction-section-heading">
        <div>
          <h4>Latest Prediction</h4>
          <p>Saved battery intelligence results</p>
        </div>

        <span
          className={`prediction-status ${
            hasPrediction
              ? "available"
              : "unavailable"
          }`}
        >
          {hasPrediction ? status : "No prediction"}
        </span>
      </div>

      {!hasPrediction ? (
        <p className="prediction-empty">
          No saved prediction was found for this vehicle.
          Results will appear here when a matching record
          is available.
        </p>
      ) : (
        <>
          <div className="prediction-metrics">
            {fields.map((field) => (
              <div
                className="prediction-metric"
                key={field.label}
              >
                <span>{field.label}</span>
                <strong>
                  {formatMetric(
                    getValue(prediction, field.keys),
                    field.suffix
                  )}
                </strong>
              </div>
            ))}
          </div>

          <div className="prediction-meta">
            <span>
              Prediction date: {formatDate(predictionDate)}
            </span>

            {modelName && (
              <span>Model: {String(modelName)}</span>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/* ---------------- FLEET VEHICLE CARD ---------------- */

function VehicleSummary({ item = {} }) {
  const vehicle = item.vehicle || {};
  const cycle = item.latest_battery_record || {};
  const prediction = item.latest_prediction || {};

  const soh =
    getSoH(prediction) ??
    getSoH(cycle);

  const rul =
    getRUL(prediction) ??
    getRUL(cycle);

  const cycleNumber = getValue(cycle, [
    "cycle",
    "cycle_number",
  ]);

  return (
    <article className="vehicle-card">
      <div className="vehicle-card-top">
        <div className="vehicle-icon">EV</div>

        <div className="vehicle-heading">
          <h3>
            {vehicle.vehicle_brand || "Vehicle"}{" "}
            {vehicle.vehicle_model || ""}
          </h3>

          <p>
            {vehicle.registration_number ||
              "Registration unavailable"}
          </p>
        </div>

        <span className="status-pill">Registered</span>
      </div>

      <div className="vehicle-metrics">
        <div>
          <span>State of Health</span>
          <strong>{formatMetric(soh, "%")}</strong>
        </div>

        <div>
          <span>Remaining Useful Life</span>
          <strong>{formatMetric(rul)}</strong>
        </div>

        <div>
          <span>Latest cycle</span>
          <strong>{cycleNumber ?? "—"}</strong>
        </div>
      </div>

      <PredictionDetails prediction={prediction} />

      <div className="vehicle-card-bottom">
        <span>Vehicle linked to account</span>

        <span>
          {Object.keys(prediction).length > 0
            ? "Saved prediction found"
            : "No saved prediction"}
        </span>
      </div>
    </article>
  );
}

/* ---------------- PREDICTION HISTORY TABLE ---------------- */

function PredictionHistory({ records, loading, error }) {
  function getVehicleName(record) {
    const vehicle = record.vehicle || {};

    return [
      vehicle.vehicle_brand,
      vehicle.vehicle_model,
      vehicle.registration_number,
    ]
      .filter(Boolean)
      .join(" ") ||
      record.registration_number ||
      record.vehicle_id ||
      "Vehicle";
  }

  return (
    <section className="section-block">
      <div className="section-heading">
        <div>
          <h3>Prediction history</h3>

          <p className="muted">
            Historical battery health predictions for your
            associated fleet.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="empty-state">
          Loading prediction history…
        </div>
      ) : error ? (
        <div className="alert error-alert" role="alert">
          {error}
        </div>
      ) : records.length === 0 ? (
        <div className="empty-state">
          <h3>No prediction history yet</h3>

          <p>
            Once predictions are saved for vehicles associated
            with your company, their historical records will
            appear here.
          </p>
        </div>
      ) : (
        <div className="history-table-wrapper">
          <table className="history-table">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Prediction type</th>
                <th>Estimated SoH</th>
                <th>Degradation</th>
                <th>Cycle</th>
                <th>Prediction date</th>
              </tr>
            </thead>

            <tbody>
              {records.map((record, index) => {
                const soh = getSoH(record);

                const degradation = getValue(record, [
                  "degradation",
                  "degradation_percentage",
                  "degradation_percent",
                ]);

                const cycle =
                  getValue(record, [
                    "cycle",
                    "cycle_number",
                  ]) ??
                  getValue(record.input_features, ["cycle"]);

                const date = getPredictionDate(record);

                const type = String(
                  record.prediction_type || "soh"
                )
                  .replaceAll("_", " ")
                  .replace(/\b\w/g, (letter) =>
                    letter.toUpperCase()
                  );

                return (
                  <tr
                    key={
                      record.id ||
                      record._id ||
                      `${date}-${index}`
                    }
                  >
                    <td>{getVehicleName(record)}</td>
                    <td>{type}</td>
                    <td>{formatMetric(soh, "%")}</td>
                    <td>{formatMetric(degradation, "%")}</td>
                    <td>{cycle ?? "—"}</td>
                    <td>{formatDate(date)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------------- COMPANY / FLEET DASHBOARD ---------------- */

function CompanyDashboard({ token, account, onLogout }) {
  const [dashboard, setDashboard] = useState(null);
  const [history, setHistory] = useState([]);

  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);

  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setHistoryLoading(true);

    setError("");
    setHistoryError("");

    const [dashboardResult, historyResult] =
      await Promise.allSettled([
        apiRequest("/auth/fleet/dashboard", {}, token),
        apiRequest("/auth/fleet/history", {}, token),
      ]);

    if (dashboardResult.status === "fulfilled") {
      setDashboard(dashboardResult.value);
    } else {
      setError(
        dashboardResult.reason?.message ||
          "Unable to load the fleet dashboard."
      );
      setDashboard(null);
    }

    if (historyResult.status === "fulfilled") {
      const result = historyResult.value;

      const records = Array.isArray(result)
        ? result
        : result?.history ||
          result?.predictions ||
          result?.records ||
          [];

      setHistory(Array.isArray(records) ? records : []);
    } else {
      setHistoryError(
        historyResult.reason?.message ||
          "Unable to load prediction history."
      );
      setHistory([]);
    }

    setLoading(false);
    setHistoryLoading(false);
  }, [token]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const vehicles = Array.isArray(dashboard?.vehicles)
    ? dashboard.vehicles
    : [];

  const sohCount = vehicles.filter((item) => {
    return (
      getSoH(item?.latest_prediction || {}) !== null ||
      getSoH(item?.latest_battery_record || {}) !== null
    );
  }).length;

  const predictionCount = vehicles.filter(
    (item) =>
      item?.latest_prediction &&
      Object.keys(item.latest_prediction).length > 0
  ).length;

  const companyName =
    dashboard?.company_name ||
    account.company_name ||
    "Company Dashboard";

  return (
    <main className="dashboard-page">
      <header className="dashboard-header">
        <div className="portal-brand compact-brand">
          <div className="brand-symbol">B</div>

          <div>
            <h1>
              BATTERY<span>IQ</span>
            </h1>
            <p>Company intelligence</p>
          </div>
        </div>

        <div className="header-actions">
          <span
            className="user-chip"
            title={account.name || account.email}
          >
            {account.name ||
              account.email ||
              "Company Admin"}
          </span>

          <button
            type="button"
            className="secondary-button"
            onClick={onLogout}
          >
            Log out
          </button>
        </div>
      </header>

      <section className="dashboard-content">
        <div className="dashboard-intro">
          <div>
            <div className="eyebrow">FLEET OVERVIEW</div>
            <h2>{companyName}</h2>

            <p className="muted">
              Monitor associated vehicles, battery data, and
              saved predictions.
            </p>
          </div>

          <button
            type="button"
            className="secondary-button refresh-button"
            onClick={loadDashboard}
            disabled={loading || historyLoading}
          >
            {loading || historyLoading
              ? "Loading…"
              : "Refresh data"}
          </button>
        </div>

        {error && (
          <div className="alert error-alert" role="alert">
            {error}
          </div>
        )}

        <div className="metric-grid">
          <MetricCard
            label="Associated vehicles"
            value={dashboard ? vehicles.length : "—"}
            detail="Vehicles matched to this company"
          />

          <MetricCard
            label="Available SoH records"
            value={dashboard ? sohCount : "—"}
            detail="Vehicles with recorded SoH values"
          />

          <MetricCard
            label="Historical predictions"
            value={historyLoading ? "…" : history.length}
            detail="Saved prediction log entries"
          />

          <MetricCard
            label="Vehicles with latest predictions"
            value={dashboard ? predictionCount : "—"}
            detail="Vehicles with a latest prediction"
          />
        </div>

        <section className="section-block">
          <div className="section-heading">
            <div>
              <h3>Company vehicles</h3>

              <p className="muted">
                Available database values are shown below.
                Missing metrics appear as dashes.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="empty-state">
              Loading company vehicle data…
            </div>
          ) : vehicles.length > 0 ? (
            <div className="vehicle-list">
              {vehicles.map((item, index) => (
                <VehicleSummary
                  key={
                    item?.vehicle?.id ||
                    item?.vehicle?._id ||
                    item?.vehicle?.registration_number ||
                    index
                  }
                  item={item}
                />
              ))}
            </div>
          ) : !error ? (
            <div className="empty-state">
              <div className="empty-icon">EV</div>

              <h3>No associated vehicles yet</h3>

              <p>
                Vehicles will appear when the backend associates
                their registered company with your company
                account.
              </p>
            </div>
          ) : null}
        </section>

        <PredictionHistory
          records={history}
          loading={historyLoading}
          error={historyError}
        />
      </section>
    </main>
  );
}

/* ---------------- EV OWNER DASHBOARD ---------------- */

function VehicleUserDashboard({
  onLogout,
  userName,
  userEmail,
}) {
  const displayName =
    userName || userEmail || "EV Owner";

  const firstInitial =
    displayName.trim().charAt(0).toUpperCase() || "E";

  return (
    <div className="vehicle-app-root">
      <App />

      <div className="vehicle-account-toolbar">
        <div className="vehicle-account-identity">
          <span className="vehicle-account-avatar">
            {firstInitial}
          </span>

          <div className="vehicle-account-text">
            <span className="vehicle-account-label">
              SIGNED IN AS
            </span>

            <strong title={displayName}>
              {displayName}
            </strong>
          </div>
        </div>

        <button
          type="button"
          className="vehicle-logout-button"
          onClick={onLogout}
        >
          Log out
        </button>
      </div>
    </div>
  );
}

/* ---------------- MAIN PORTAL ---------------- */

export default function FleetPortal() {
  const [session, setSession] = useState(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SESSION_KEY);

      if (saved) {
        const parsed = JSON.parse(saved);

        if (
          parsed &&
          typeof parsed === "object" &&
          (parsed.token || parsed.access_token) &&
          parsed.role
        ) {
          const normalized = normalizeSession(parsed);

          setSession(normalized);

          // Rewrite legacy sessions without Battery ID fields.
          localStorage.setItem(
            SESSION_KEY,
            JSON.stringify(normalized)
          );
        } else {
          localStorage.removeItem(SESSION_KEY);
        }
      }
    } catch {
      localStorage.removeItem(SESSION_KEY);
    } finally {
      setSessionLoaded(true);
    }
  }, []);

  async function handleLogin(data) {
    const nextSession = normalizeSession(data);

    if (!nextSession.token || !nextSession.role) {
      throw new Error(
        "The login response does not contain a valid session."
      );
    }

    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify(nextSession)
    );

    setSession(nextSession);

    try {
      const me = await apiRequest(
        "/auth/me",
        {},
        nextSession.token
      );

      const refreshedSession = normalizeSession({
        ...nextSession,
        ...me,
        token: nextSession.token,
        role: me.role || nextSession.role,
        name:
          me.name ||
          me.full_name ||
          nextSession.name,
        email: me.email || nextSession.email,
        company_name:
          me.company_name ||
          nextSession.company_name,
      });

      localStorage.setItem(
        SESSION_KEY,
        JSON.stringify(refreshedSession)
      );

      setSession(refreshedSession);
    } catch (err) {
      // A successful login remains valid even if refreshing
      // the account profile fails.
      console.warn(
        "Could not refresh account details:",
        err.message
      );
    }
  }

  function handleLogout() {
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
  }

  if (!sessionLoaded) {
    return (
      <div className="portal-loading">
        Loading BATTERYIQ…
      </div>
    );
  }

  if (!session?.token) {
    return <AuthPage onLogin={handleLogin} />;
  }

  if (session.role === "company_admin") {
    return (
      <CompanyDashboard
        token={session.token}
        account={session}
        onLogout={handleLogout}
      />
    );
  }

  if (session.role === "vehicle_user") {
    return (
      <VehicleUserDashboard
        onLogout={handleLogout}
        userName={session.name}
        userEmail={session.email}
      />
    );
  }

  return (
    <main className="portal-page">
      <section className="auth-card">
        <h2>Session could not be recognized</h2>

        <p className="muted">
          Your account role is not recognized. Please sign
          in again.
        </p>

        <button
          type="button"
          className="primary-button"
          onClick={handleLogout}
        >
          Return to login
        </button>
      </section>
    </main>
  );
}