
import { useEffect, useState } from "react";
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
  battery_id: "",
};

const emptyAdminForm = {
  company_name: "",
  email: "",
  password: "",
};

async function apiRequest(path, options = {}, token = null) {
  const headers = { ...(options.headers || {}) };

  if (
    options.body &&
    typeof options.body === "string" &&
    !headers["Content-Type"]
  ) {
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
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : `Request failed (${response.status}). Please try again.`
    );
  }

  return data;
}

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

      <select required value={value} onChange={onChange}>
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

/* --------------------------------------------------
   LOGIN AND REGISTRATION
-------------------------------------------------- */

function AuthPage({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [accountType, setAccountType] = useState("user");

  const [userForm, setUserForm] = useState(emptyUserForm);
  const [adminForm, setAdminForm] = useState(emptyAdminForm);

  const [loginForm, setLoginForm] = useState({
    email: "",
    password: "",
  });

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

      onLogin(data);
    } catch (err) {
      setError(err.message || "Unable to complete your request.");
    } finally {
      setBusy(false);
    }
  }

  function changeMode(nextMode) {
    setMode(nextMode);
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
              className={accountType === "user" ? "selected" : ""}
              onClick={() => {
                setAccountType("user");
                setError("");
              }}
            >
              EV Owner
            </button>

            <button
              type="button"
              className={accountType === "admin" ? "selected" : ""}
              onClick={() => {
                setAccountType("admin");
                setError("");
              }}
            >
              Fleet Admin
            </button>
          </div>
        )}

        <form className="portal-form" onSubmit={handleSubmit}>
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
                Your dashboard displays vehicles associated with your
                company when matching records are available.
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
                  updateForm(setUserForm, "name", event.target.value)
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
                  updateForm(setUserForm, "email", event.target.value)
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
                  updateForm(setUserForm, "phone", event.target.value)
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

              <Field
                label="Battery ID (optional)"
                value={userForm.battery_id}
                onChange={(event) =>
                  updateForm(
                    setUserForm,
                    "battery_id",
                    event.target.value
                  )
                }
                placeholder="Enter your battery ID if known"
              />

              <p className="form-note">
                Your selected vehicle brand helps associate your vehicle
                with the relevant company dashboard.
              </p>
            </>
          )}

          {error && (
            <div className="alert error-alert" role="alert">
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
            onClick={() =>
              changeMode(mode === "login" ? "signup" : "login")
            }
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

/* --------------------------------------------------
   SHARED DASHBOARD HELPERS
-------------------------------------------------- */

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

    if (value !== undefined && value !== null && value !== "") {
      return value;
    }
  }

  return null;
}

function formatMetric(value, suffix = "") {
  if (value === null || value === undefined || value === "") {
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

/* --------------------------------------------------
   SAVED BATTERY PREDICTION DETAILS
-------------------------------------------------- */

function getPredictionStatus(prediction) {
  if (!prediction || Object.keys(prediction).length === 0) {
    return "No prediction available";
  }

  return (
    getValue(prediction, [
      "health_status",
      "battery_status",
      "status",
      "classification",
      "health_classification",
    ]) || "Prediction available"
  );
}

function PredictionDetails({ prediction }) {
  const fields = [
    {
      label: "State of Health",
      keys: ["soh", "SOH", "state_of_health"],
      suffix: "%",
    },
    {
      label: "State of Charge",
      keys: ["soc", "SOC", "state_of_charge"],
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
      keys: ["rul", "RUL", "remaining_useful_life"],
      suffix: "",
    },
  ];

  const hasPrediction =
    prediction && Object.keys(prediction).length > 0;

  const predictionDate = getValue(prediction, [
    "created_at",
    "timestamp",
    "prediction_date",
    "predicted_at",
  ]);

  const modelName = getValue(prediction, ["model_name", "model"]);

  return (
    <section className="prediction-section">
      <div className="prediction-section-heading">
        <div>
          <h4>Latest Prediction</h4>
          <p>Saved battery intelligence results</p>
        </div>

        <span
          className={`prediction-status ${
            hasPrediction ? "available" : "unavailable"
          }`}
        >
          {getPredictionStatus(prediction)}
        </span>
      </div>

      {!hasPrediction ? (
        <p className="prediction-empty">
          No saved prediction was found for this battery. Prediction
          details will appear here when a matching record is available.
        </p>
      ) : (
        <>
          <div className="prediction-metrics">
            {fields.map((field) => (
              <div className="prediction-metric" key={field.label}>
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

/* --------------------------------------------------
   COMPANY VEHICLE SUMMARY
-------------------------------------------------- */

function VehicleSummary({ item = {} }) {
  const vehicle = item.vehicle || {};
  const cycle = item.latest_battery_record || {};
  const prediction = item.latest_prediction || {};

  const soh =
    getValue(prediction, ["soh", "SOH", "state_of_health"]) ??
    getValue(cycle, ["soh", "SOH", "state_of_health"]);

  const soc =
    getValue(prediction, ["soc", "SOC", "state_of_charge"]) ??
    getValue(cycle, ["soc", "SOC", "state_of_charge"]);

  const rul =
    getValue(prediction, ["rul", "RUL", "remaining_useful_life"]) ??
    getValue(cycle, ["rul", "RUL", "remaining_useful_life"]);

  const cycleNumber = getValue(cycle, ["cycle", "cycle_number"]);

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
          <span>State of Charge</span>
          <strong>{formatMetric(soc, "%")}</strong>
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
        <span>
          Battery ID: {vehicle.battery_id || "Not provided"}
        </span>

        <span>
          {Object.keys(prediction).length > 0
            ? "Saved prediction found"
            : "No saved prediction"}
        </span>
      </div>
    </article>
  );
}

/* --------------------------------------------------
   COMPANY ADMIN DASHBOARD
-------------------------------------------------- */

function CompanyDashboard({ token, account, onLogout }) {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadDashboard() {
    setLoading(true);
    setError("");

    try {
      const data = await apiRequest(
        "/auth/fleet/dashboard",
        {},
        token
      );

      setDashboard(data);
    } catch (err) {
      setError(
        err.message || "Unable to load the fleet dashboard."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, [token]);

  const vehicles = Array.isArray(dashboard?.vehicles)
    ? dashboard.vehicles
    : [];

  const sohCount = vehicles.filter((item) => {
    const prediction = item?.latest_prediction;
    const cycle = item?.latest_battery_record;

    return (
      getValue(prediction, ["soh", "SOH", "state_of_health"]) !== null ||
      getValue(cycle, ["soh", "SOH", "state_of_health"]) !== null
    );
  }).length;

  const rulCount = vehicles.filter((item) => {
    const prediction = item?.latest_prediction;
    const cycle = item?.latest_battery_record;

    return (
      getValue(prediction, ["rul", "RUL", "remaining_useful_life"]) !==
        null ||
      getValue(cycle, ["rul", "RUL", "remaining_useful_life"]) !== null
    );
  }).length;

  const predictionCount = vehicles.filter(
    (item) =>
      item?.latest_prediction &&
      Object.keys(item.latest_prediction).length > 0
  ).length;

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
          <span className="user-chip">
            {account.name ||
              account.username ||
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

            <h2>
              {dashboard?.company_name ||
                account.company_name ||
                "Company Dashboard"}
            </h2>

            <p className="muted">
              Monitor associated vehicles and their available battery
              data and saved predictions.
            </p>
          </div>

          <button
            type="button"
            className="secondary-button"
            onClick={loadDashboard}
            disabled={loading}
          >
            {loading ? "Loading…" : "Refresh data"}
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
            label="Available RUL records"
            value={dashboard ? rulCount : "—"}
            detail="Vehicles with recorded RUL values"
          />

          <MetricCard
            label="Saved predictions"
            value={dashboard ? predictionCount : "—"}
            detail="Vehicles with a returned prediction record"
          />
        </div>

        <section className="section-block">
          <div className="section-heading">
            <div>
              <h3>Company vehicles</h3>

              <p className="muted">
                Only available database values are shown. Missing
                metrics appear as dashes.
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
                    item?.vehicle?.registration_number ||
                    index
                  }
                  item={item}
                />
              ))}
            </div>
          ) : (
            !error && (
              <div className="empty-state">
                <div className="empty-icon">EV</div>
                <h3>No associated vehicles yet</h3>

                <p>
                  Vehicles will appear when the backend associates
                  their registered company with your company account.
                </p>
              </div>
            )
          )}
        </section>
      </section>
    </main>
  );
}

/* --------------------------------------------------
   EV OWNER DASHBOARD
-------------------------------------------------- */

function VehicleUserDashboard({
  onLogout,
  userName,
  userEmail,
}) {
  const displayName = userName || userEmail || "EV Owner";

  return (
    <div className="vehicle-app-root">
      <div className="vehicle-account-actions">
        <span
          className="vehicle-user-name"
          title={displayName}
        >
          {displayName}
        </span>

        <button
          type="button"
          className="vehicle-logout-button"
          onClick={onLogout}
        >
          Log out
        </button>
      </div>

      <App />
    </div>
  );
}

/* --------------------------------------------------
   ROOT PORTAL AND SESSION MANAGEMENT
-------------------------------------------------- */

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
          parsed.token &&
          parsed.role
        ) {
          setSession(parsed);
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

  function handleLogin(data) {
    const nextSession = {
      token: data.access_token,
      role: data.role,
      name:
        data.name ||
        data.full_name ||
        data.username ||
        "",
      username:
        data.username ||
        data.name ||
        data.full_name ||
        "",
      email: data.email || "",
      company_name: data.company_name || "",
    };

    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify(nextSession)
    );

    setSession(nextSession);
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
        userName={session.name || session.username}
        userEmail={session.email}
      />
    );
  }

  return (
    <main className="portal-page">
      <section className="auth-card">
        <h2>Session could not be recognized</h2>

        <p className="muted">
          Your account role is not recognized. Please sign in again.
          If the problem continues, check the role returned by the
          backend.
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
