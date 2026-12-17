import { useState } from "react";
import { Link } from "react-router-dom";
import { sendPasswordReset } from "../api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await sendPasswordReset(email);
      setSent(true);
    } catch (err) {
      setError(
        err.code === "auth/too-many-requests"
          ? "Too many attempts. Try again later."
          : "Could not send the reset email. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1>WebKit Wallpaper</h1>
        <p className="subtitle">Reset your password</p>

        {sent ? (
          <p>
            If an account exists for <strong>{email}</strong>, we sent a link to set a new
            password. Check your inbox.
          </p>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                autoFocus
              />
            </div>

            {error && <div className="auth-error">{error}</div>}

            <button type="submit" disabled={loading}>
              {loading ? "Sending..." : "Send reset link"}
            </button>
          </form>
        )}

        <p className="auth-switch">
          <Link to="/login" className="link-btn">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
