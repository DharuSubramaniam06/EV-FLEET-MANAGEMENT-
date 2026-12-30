
import { useEffect, useState } from "react";
import "./App.css";

const API = "http://127.0.0.1:8000";
const SESSION_KEY = "batteryIQSession";
const EOL_SOH = 80;

const initialValues = {
  cycle: "500",
  charge_capacity: "1.05",
  temperature_avg: "33",
  temperature_max: "36",
  temperature_min: "30",
  internal_resistance: "0.015",
  charge_time: "45",
};

const fields = [
  { name: "cycle", label: "Battery cycle number", hint: "Current charge/discharge cycle", min: "0", step: "1" },
  { name: "charge_capacity", label: "Charge capacity", hint: "Capacity in dataset units", min: "0.000001", step: "any" },
  { name: "temperature_avg", label: "Average temperature (°C)", hint: "Average during the cycle", step: "any" },
  { name: "temperature_max", label: "Maximum temperature (°C)", hint: "Highest recorded temperature", step: "any" },
  { name: "temperature_min", label: "Minimum temperature (°C)", hint: "Lowest recorded temperature", step: "any" },
  { name: "internal_resistance", label: "Internal resistance", hint: "Resistance in dataset units", min: "0", step: "any" },
  { name: "charge_time", label: "Charge time", hint: "Charging duration in dataset units", min: "0", step: "any" },
];

function getSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
  } catch {
    return null;
  }
}

function calculateRUL(soh) {
  if (!Number.isFinite(soh)) return null;
  if (soh <= EOL_SOH) return 0;

  // Illustrative estimate only; this is not a trained RUL model.
  const degradationRate = soh > 90 ? 0.02 : 0.03;
  return Math.ceil((soh - EOL_SOH) / degradationRate);
}

function getBatteryRecommendations(values, soh) {
  const recommendations = [];
  const maxTemp = Number(values.temperature_max);
  const minTemp = Number(values.temperature_min);
  const resistance = Number(values.internal_resistance);

  recommendations.push(
    maxTemp > 40
      ? {
          title: "Manage battery temperature",
          detail: "Avoid excessive heat and follow the manufacturer's temperature and cooling guidance.",
        }
      : {
          title: "Keep the battery cool",
          detail: "Park in shaded areas when possible and avoid unnecessary heat exposure.",
        }
  );

  if (minTemp < 0) {
    recommendations.push({
      title: "Take care in cold conditions",
      detail: "Follow your vehicle manufacturer's guidance for charging a cold battery.",
    });
  }

  if (resistance > 0.03) {
    recommendations.push({
      title: "Monitor battery resistance",
      detail: "Check the resistance measurement against the battery manufacturer's specifications.",
    });
  }

  recommendations.push(
    soh < 85
      ? {
          title: "Monitor battery health",
          detail: "Track range and performance and consider a professional battery assessment if performance declines.",
        }
      : {
          title: "Follow suitable charging practices",
          detail: "Use the recommended charger and follow the manufacturer's charging limits.",
        }
  );

  recommendations.push({
    title: "Avoid unnecessary fast charging",
    detail: "When practical, use slower charging and follow the manufacturer's recommendations.",
  });

  return recommendations;
}

function formatNumber(value, digits = 2) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : "—";
}

function App() {
  const [values, setValues] = useState(initialValues);
  const [result, setResult] = useState(null);
  const [predictionType, setPredictionType] = useState("current");
  const [predicting, setPredicting] = useState(false);
  const [apiHealthy, setApiHealthy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    fetch(`${API}/health`)
      .then((response) => {
        if (!response.ok) throw new Error("Backend unavailable");
        return response.json();
      })
      .then((health) => {
        if (!cancelled) {
          setApiHealthy(health?.status === "healthy");
        }
      })
      .catch(() => {
        if (!cancelled) setApiHealthy(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function handleChange(event) {
    const { name, value } = event.target;
    setValues((previous) => ({ ...previous, [name]: value }));
    setResult(null);
    setError("");
  }

  async function handlePrediction(type) {
    setPredictionType(type);
    setError("");
    setResult(null);

    for (const field of fields) {
      const value = values[field.name];

      if (value.trim() === "" || !Number.isFinite(Number(value))) {
        setError(`Please enter a valid value for ${field.label}.`);
        return;
      }
    }

    if (Number(values.cycle) < 0) {
      setError("Cycle number cannot be negative.");
      return;
    }

    if (Number(values.charge_capacity) <= 0) {
      setError("Charge capacity must be greater than zero.");
      return;
    }

    if (
      Number(values.internal_resistance) < 0 ||
      Number(values.charge_time) < 0
    ) {
      setError("Internal resistance and charge time cannot be negative.");
      return;
    }

    if (Number(values.temperature_min) > Number(values.temperature_max)) {
      setError("Minimum temperature cannot exceed maximum temperature.");
      return;
    }

    if (
      Number(values.temperature_avg) < Number(values.temperature_min) ||
      Number(values.temperature_avg) > Number(values.temperature_max)
    ) {
      setError("Average temperature must be between minimum and maximum temperature.");
      return;
    }

    const session = getSession();
    const token = session?.token || session?.access_token;

    if (!token) {
      setError("Please sign in to your vehicle account before predicting.");
      return;
    }

    setPredicting(true);

    try {
      const payload = Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key, Number(value)])
      );

      const endpoint =
        type === "current"
          ? "/predict-current-soh-7"
          : "/predict-future-soh-7";

      const response = await fetch(`${API}${endpoint}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : `Prediction request failed (${response.status}).`
        );
      }

      setResult(data);
      setApiHealthy(true);
    } catch (err) {
      setError(`Prediction failed: ${err.message || "Unexpected error"}`);
      setApiHealthy(false);
    } finally {
      setPredicting(false);
    }
  }

  const isFuture = predictionType === "future";

  const predictedValue = result
    ? Number(
        isFuture
          ? result.predicted_future_soh
          : result.predicted_soh
      )
    : null;

  const hasValidPrediction =
    predictedValue !== null && Number.isFinite(predictedValue);

  const healthLabel = !hasValidPrediction
    ? ""
    : predictedValue >= 90
      ? "High estimated health"
      : predictedValue >= 80
        ? "Moderate estimated health"
        : predictedValue >= 70
          ? "Degraded battery health"
          : "Low estimated health";

  const rul = hasValidPrediction ? calculateRUL(predictedValue) : null;

  const recommendations =
    hasValidPrediction && result
      ? getBatteryRecommendations(values, predictedValue)
      : [];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">B</div>
          <div>
            <strong>BATTERY<span>IQ</span></strong>
            <small>BATTERY INTELLIGENCE</small>
          </div>
        </div>

        <div className="nav-label">PREDICTIONS</div>

        {["current", "future"].map((type) => (
          <button
            key={type}
            type="button"
            className={`nav-item ${predictionType === type ? "active" : "muted"}`}
            aria-pressed={predictionType === type}
            onClick={() => {
              setPredictionType(type);
              setResult(null);
              setError("");
            }}
          >
            <span aria-hidden="true">{type === "current" ? "◎" : "◷"}</span>
            {type === "current" ? "Current SoH" : "Future SoH"}
          </button>
        ))}

        <div className="sidebar-bottom">
          <span
            className="status-dot"
            style={{ background: apiHealthy ? "#16a34a" : "#dc2626" }}
            aria-hidden="true"
          />
          <div>
            <strong>Backend status</strong>
            <small>{apiHealthy ? "Connected" : "Disconnected"}</small>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            BATTERYIQ <span>/</span>{" "}
            <strong>{isFuture ? "Future SoH" : "Current SoH"}</strong>
          </div>
          <div className="api-indicator" role="status">
            <span
              className="status-dot"
              style={{ background: apiHealthy ? "#16a34a" : "#dc2626" }}
              aria-hidden="true"
            />
            {apiHealthy ? "System connected" : "System disconnected"}
          </div>
        </header>

        <section className="page-heading">
          <div>
            <div className="eyebrow">EV BATTERY MANAGEMENT</div>
            <h1>Battery health dashboard</h1>
            <p>Monitor estimated battery health, remaining life, and recommended care practices.</p>
          </div>
          <div className="model-chip">
            <span aria-hidden="true">▦</span> EV Battery Analytics
          </div>
        </section>

        <section className="overview-grid">
          <article className="overview-card">
            <div className="metric-icon purple" aria-hidden="true">◎</div>
            <div className="metric-label">PREDICTION</div>
            <div className="metric-value">{isFuture ? "Future" : "Current"}</div>
            <p>{isFuture ? "20 cycles ahead" : "Present cycle"}</p>
          </article>

          <article className="overview-card">
            <div className="metric-icon blue" aria-hidden="true">▦</div>
            <div className="metric-label">INPUT FEATURES</div>
            <div className="metric-value">7</div>
            <p>Battery measurements</p>
          </article>

          <article className="overview-card">
            <div className="metric-icon green" aria-hidden="true">⌁</div>
            <div className="metric-label">OUTPUT</div>
            <div className="metric-value">SoH</div>
            <p>Estimated health percentage</p>
          </article>
        </section>

        <div className="content-grid">
          <section className="panel input-panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">BATTERY DATA</div>
                <h2>Battery measurements</h2>
                <p>Enter the measurements for the cycle you want to evaluate.</p>
              </div>
              <span className="field-count">7 fields</span>
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                handlePrediction(predictionType);
              }}
            >
              <div className="form-section">
                <h3>Cycle details</h3>
                <div className="input-grid">
                  {fields.map((field) => (
                    <label className="field" key={field.name}>
                      <span>{field.label}</span>
                      <div className="input-wrap">
                        <input
                          type="number"
                          name={field.name}
                          value={values[field.name]}
                          onChange={handleChange}
                          min={field.min}
                          step={field.step}
                          required
                          disabled={predicting}
                          aria-describedby={`${field.name}-hint`}
                        />
                      </div>
                      <small id={`${field.name}-hint`}>{field.hint}</small>
                    </label>
                  ))}
                </div>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={predicting}
                  onClick={() => {
                    setValues(initialValues);
                    setResult(null);
                    setError("");
                  }}
                >
                  Reset
                </button>

                <button
                  type="button"
                  className="secondary-button"
                  disabled={predicting}
                  onClick={() => handlePrediction("current")}
                >
                  {predicting && predictionType === "current"
                    ? "Calculating..."
                    : "Current SoH"}
                </button>

                <button
                  type="button"
                  className="primary-button"
                  disabled={predicting}
                  onClick={() => handlePrediction("future")}
                >
                  {predicting && predictionType === "future"
                    ? "Calculating..."
                    : "Future SoH"}
                  {!predicting && <span aria-hidden="true">→</span>}
                </button>
              </div>
            </form>

            {error && (
              <div className="error-message" role="alert">
                <strong>Prediction could not be completed</strong>
                <p>{error}</p>
              </div>
            )}

            {result && (
              <p className="result-description" role="status">
                {result.saved_to_database
                  ? "Prediction saved to your battery record."
                  : "Prediction calculated, but the backend did not confirm that it was saved."}
              </p>
            )}
          </section>

          <aside className="right-column">
            <section className="panel result-panel" aria-live="polite">
              <div className="eyebrow">HEALTH ESTIMATE</div>
              <h2>{isFuture ? "Future battery health" : "Current battery health"}</h2>
              <p className="result-description">
                {isFuture
                  ? "Estimated SoH 20 cycles after the supplied cycle."
                  : "Estimated SoH for the supplied cycle measurements."}
              </p>

              {hasValidPrediction ? (
                <>
                  <div className="health-circle">
                    <div>
                      <strong>{formatNumber(predictedValue)}</strong>
                      <span>% SoH</span>
                    </div>
                  </div>

                  <div className="health-status">{healthLabel}</div>

                  <div className="result-detail">
                    <span>Prediction type</span>
                    <strong>{isFuture ? "Future" : "Current"}</strong>
                  </div>

                  <div className="result-detail">
                    <span>Input cycle</span>
                    <strong>{values.cycle}</strong>
                  </div>

                  {isFuture ? (
                    <div className="result-detail">
                      <span>Forecast horizon</span>
                      <strong>{result.prediction_horizon_cycles ?? 20} cycles</strong>
                    </div>
                  ) : (
                    <div className="result-detail">
                      <span>Estimated degradation</span>
                      <strong>{formatNumber(result.degradation)}%</strong>
                    </div>
                  )}
                </>
              ) : (
                <div className="empty-result">
                  <div className="empty-icon" aria-hidden="true">⌁</div>
                  <strong>No prediction yet</strong>
                  <p>Enter the battery measurements and choose a prediction to view the results.</p>
                </div>
              )}
            </section>

            {hasValidPrediction && (
              <>
                <section className="rul-highlight" aria-live="polite">
                  <div className="rul-heading">
                    <span aria-hidden="true">◷</span>
                    <span>REMAINING USEFUL LIFE</span>
                  </div>
                  <div className="rul-value">
                    {rul === null ? "—" : rul.toLocaleString()}
                  </div>
                  <div className="rul-unit">cycles remaining</div>
                </section>

                <section className="panel recommendations-panel">
                  <div className="eyebrow">BATTERY CARE</div>
                  <h2>Recommendations</h2>
                  <p className="result-description">
                    Practical steps to help maintain battery performance.
                  </p>
                  <ul className="recommendation-list">
                    {recommendations.map((item, index) => (
                      <li key={`${item.title}-${index}`}>
                        <span className="recommendation-mark" aria-hidden="true">✓</span>
                        <div>
                          <strong>{item.title}</strong>
                          <p>{item.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}
          </aside>
        </div>

        <footer className="footer">
          <span>BATTERYIQ · EV BATTERY INTELLIGENCE</span>
          <span>Battery health and lifecycle estimates</span>
        </footer>
      </main>
    </div>
  );
}

export default App;
