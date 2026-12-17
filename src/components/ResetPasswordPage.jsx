import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { updatePassword } from "../api";

// Opened from the password-reset email. Supabase signs the user in from the
// link, then they choose a new password here.
export default function ResetPasswordPage() {
  const { user, loading: authLoading, setRecovering } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  if (authLoading) return <p className="muted">Loading...</p>;

  if (!user) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <h1>WebKit Wallpaper</h1>
          <p className="subtitle">This reset link has expired or was already used.</p>
          <p className="auth-switch">
            <Link to="/forgot-password" className="link-btn">
              Send a new link
            </Link>
          </p>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    setLoading(true);
    try {
      await updatePassword(password);
      setRecovering?.(false);
      navigate("/");
    } catch (err) {
      setError(err.message || "Could not update the password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1>WebKit Wallpaper</h1>
        <p className="subtitle">Choose a new password</p>

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="password">New Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              autoFocus
            />
          </div>

          <div className="field">
            <label htmlFor="confirm">Confirm Password</label>
            <input
              id="confirm"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>

          {error && <div className="auth-error">{error}</div>}

          <button type="submit" disabled={loading}>
            {loading ? "Saving..." : "Save new password"}
          </button>
        </form>
      </div>
    </div>
  );
}
