import { useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { CheckIcon, DotIcon, LogoIcon, LogoutIcon } from "./Icons";

// Mirrors the server's rule, which stays the one that decides.
const REQUIREMENTS: [string, (p: string) => boolean][] = [
  ["at least 8 characters", (p) => p.length >= 8],
  ["a lowercase letter", (p) => /[a-z]/.test(p)],
  ["an uppercase letter", (p) => /[A-Z]/.test(p)],
  ["a number", (p) => /[0-9]/.test(p)],
  ["a special character, such as # or @", (p) => /[^A-Za-z0-9]/.test(p)],
];

export default function ChangePassword() {
  const { changePassword, logout } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!REQUIREMENTS.every(([, met]) => met(next))) return setError("Your new password does not meet all the requirements yet.");
    if (next === current) return setError("Choose a password that differs from the current one.");
    if (next !== confirm) return setError("The new passwords do not match.");
    setError("");
    setBusy(true);
    try {
      await changePassword(current, next);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const field = (label: string, value: string, onChange: (v: string) => void, autoComplete: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        className="input"
        type="password"
        required
        maxLength={128}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setError(""); // an old message must not stay next to a corrected field
        }}
      />
    </label>
  );

  return (
    <main className="auth">
      <div className="auth-card">
        <div className="brand">
          <span className="brand-mark">
            <LogoIcon />
          </span>
          PenguWave
        </div>
        <h1 className="auth-title">Set a new password</h1>
        <p className="auth-subtitle">Choose a new password to continue.</p>
        <ul className="checklist">
          <li className="checklist-title">The new password needs:</li>
          {REQUIREMENTS.map(([label, met]) => (
            <li key={label} className={met(next) ? "met" : undefined}>
              {met(next) ? <CheckIcon /> : <DotIcon />} {label}
              <span className="visually-hidden">{met(next) ? " (done)" : " (missing)"}</span>
            </li>
          ))}
        </ul>
        <form className="form" onSubmit={handleSubmit}>
          {field("Current password", current, setCurrent, "current-password")}
          {field("New password", next, setNext, "new-password")}
          {field("Repeat new password", confirm, setConfirm, "new-password")}
          {error && <p role="alert" className="alert">{error}</p>}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            Set password
          </button>
        </form>
        <div className="auth-footer">
          <button onClick={logout} className="btn btn-sm">
            <LogoutIcon />
            Log out
          </button>
        </div>
      </div>
    </main>
  );
}
