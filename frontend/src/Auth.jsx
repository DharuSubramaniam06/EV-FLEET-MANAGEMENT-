
import { useState } from "react";
import "./Auth.css";

const API = "http://127.0.0.1:8000";

export default function Auth({ onLogin }) {
  const [page, setPage] = useState("login");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [form, setForm] = useState({
    name: "",
    fleet_name: "",
    email: "",
    phone: "",
    fleet_size: "1",
    password: "",
  });

  function update(event) {
    setForm((previous) => ({
      ...previous,
      [event.target.name]: event.target.value,
    }));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const response = await fetch(
        `${API}/auth/${page === "signup" ? "signup" : "login"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            page === "signup"
              ? { ...form, fleet_size: Number(form.fleet_size) }
              : { email: form.email, password: form.password }
          ),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : "Please check the details you entered."
        );
      }

      if (page === "signup") {
        setPage("login");
        setForm((previous) => ({ ...previous, password: "" }));
        setError("Account created successfully. Please log in.");
      } else {
        localStorage.setItem("batteryToken", data.access_token);
        onLogin(data);
      }
    } catch (err) {
      setError(
        err.message === "Failed to fetch"
          ? "Cannot connect to the backend. Please start FastAPI."
          : err.message
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <h1>
          BATTERY<span>IQ</span>
        </h1>
        <p>EV Battery Intelligence & Fleet Management</p>

        <div className="auth-tabs">
          <button
            type="button"
            className={page === "login" ? "active" : ""}
            onClick={() => {
              setPage("login");
              setError("");
            }}
          >
            Login
          </button>

          <button
            type="button"
            className={page === "signup" ? "active" : ""}
            onClick={() => {
              setPage("signup");
              setError("");
            }}
          >
            Sign Up
          </button>
        </div>

        {page === "signup" && (
          <>
            <input
              name="name"
              placeholder="Administrator name"
              value={form.name}
              onChange={update}
              minLength={2}
              required
            />

            <input
              name="fleet_name"
              placeholder="Company / fleet name"
              value={form.fleet_name}
              onChange={update}
              minLength={2}
              required
            />
          </>
        )}

        <input
          name="email"
          type="email"
          placeholder="Work email"
          value={form.email}
          onChange={update}
          required
        />

        {page === "signup" && (
          <>
            <input
              name="phone"
              type="tel"
              placeholder="Phone number"
              value={form.phone}
              onChange={update}
              minLength={7}
              required
            />

            <input
              name="fleet_size"
              type="number"
              min="1"
              step="1"
              placeholder="Number of vehicles"
              value={form.fleet_size}
              onChange={update}
              required
            />
          </>
        )}

        <input
          name="password"
          type="password"
          placeholder="Password (minimum 8 characters)"
          value={form.password}
          onChange={update}
          minLength={8}
          maxLength={128}
          required
        />

        {error && (
          <div className="auth-message" role="alert">
            {error}
          </div>
        )}

        <button
          className="auth-submit"
          type="submit"
          disabled={loading}
        >
          {loading
            ? "Please wait..."
            : page === "signup"
              ? "Create Account"
              : "Login"}
        </button>

        <small>
          {page === "signup"
            ? "Register your fleet to get started."
            : "Log in to access your battery dashboard."}
        </small>
      </form>
    </div>
  );
}
