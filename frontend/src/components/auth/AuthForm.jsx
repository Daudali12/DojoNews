import React, { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { apiFetch, authUrl } from "../../api";

function AuthForm({ mode }) {
  const isRegister = mode === "register";
  const isResetRequest = mode === "reset-request";
  const isResetConfirm = mode === "reset-confirm";
  const { user, isLoading, login, register, csrfToken } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [resetToken, setResetToken] = useState(searchParams.get("token") || "");
  const [devResetToken, setDevResetToken] = useState("");
  const [notice, setNotice] = useState("");
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (!cooldownUntil) return undefined;

    const updateCooldown = () => {
      const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setCooldownSeconds(remaining);
      if (remaining === 0) {
        setCooldownUntil(0);
        setError("");
      }
    };

    updateCooldown();
    const timer = window.setInterval(updateCooldown, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  if (!isLoading && user && !isResetRequest && !isResetConfirm) {
    return <Navigate to="/dashboard/posts" replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (cooldownSeconds > 0) return;
    setError("");
    setIsSubmitting(true);

    try {
      if (isResetRequest) {
        const response = await apiFetch(authUrl("/password-reset/request"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken,
          },
          body: JSON.stringify({ email }),
        });
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || "Could not request a password reset.");
        }
        setNotice(result.message);
        if (result.developmentResetToken) {
          setResetToken(result.developmentResetToken);
          setDevResetToken(result.developmentResetToken);
        }
        return;
      }
      if (isResetConfirm) {
        const response = await apiFetch(authUrl("/password-reset/confirm"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken,
          },
          body: JSON.stringify({ token: resetToken, password }),
        });
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || "Could not reset your password.");
        }
        setNotice(result.message);
        navigate("/login", { replace: true });
        return;
      }
      if (isRegister) {
        await register({ email, password });
      } else {
        await login({ email, password });
      }

      const destination =
        location.state?.from?.pathname &&
        location.state.from.pathname.startsWith("/") &&
        !location.state.from.pathname.startsWith("//")
          ? location.state.from.pathname
          : "/dashboard/posts";
      navigate(destination, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
      if (
        !isRegister &&
        !isResetRequest &&
        !isResetConfirm &&
        requestError.retryAfterSeconds > 0
      ) {
        setCooldownUntil(Date.now() + requestError.retryAfterSeconds * 1000);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const cooldownLabel = `${Math.floor(cooldownSeconds / 60)}:${String(
    cooldownSeconds % 60
  ).padStart(2, "0")}`;

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-heading">
        <p className="eyebrow">DOJO JOURNAL</p>
        <h1 id="auth-heading">
          {isRegister
            ? "Create your writer account"
            : isResetRequest
              ? "Reset your password"
              : isResetConfirm
                ? "Choose a new password"
                : "Welcome back"}
        </h1>
        <p>
          {isRegister
            ? "Sign up to save drafts and publish your stories."
            : isResetRequest
              ? "Enter your account email."
              : isResetConfirm
                ? "Enter the reset token and a new password."
                : "Sign in to manage your stories."}
        </p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {cooldownSeconds > 0 && (
          <p className="form-hint" role="status">
            Sign in available in {cooldownLabel}.
          </p>
        )}
        {notice && (
          <div className="admin-notice" role="status">
            <p>{notice}</p>
            {isResetRequest && devResetToken && (
              <p className="dev-reset-link">
                Development reset link:{" "}
                <Link to={`/reset-password?token=${encodeURIComponent(devResetToken)}`}>
                  Choose a new password
                </Link>
              </p>
            )}
          </div>
        )}
        <form onSubmit={handleSubmit}>
          <label htmlFor="auth-email">Email</label>
          <input
            autoComplete="email"
            id="auth-email"
            maxLength="254"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />
          {!isResetRequest && (
            <>
              {isResetConfirm && (
                <>
                  <label htmlFor="auth-reset-token">Reset token</label>
                  <input
                    autoComplete="off"
                    id="auth-reset-token"
                    onChange={(event) => setResetToken(event.target.value)}
                    required
                    type="text"
                    value={resetToken}
                  />
                </>
              )}
              <label htmlFor="auth-password">Password</label>
              <input
                autoComplete={isRegister || isResetConfirm ? "new-password" : "current-password"}
                id="auth-password"
                maxLength="128"
                minLength={isRegister || isResetConfirm ? "12" : undefined}
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
            </>
          )}
          {isRegister && (
            <p className="form-hint">Use at least 12 characters.</p>
          )}
          <button
            disabled={
              isSubmitting ||
              isLoading ||
              (!isRegister &&
                !isResetRequest &&
                !isResetConfirm &&
                cooldownSeconds > 0)
            }
            type="submit"
          >
            {isSubmitting
              ? "Please wait..."
              : isRegister
                ? "Create account"
                : isResetRequest
                  ? "Request reset"
                  : isResetConfirm
                    ? "Update password"
                    : "Sign in"}
          </button>
        </form>
        <p className="auth-switch">
          {isRegister ? "Already have an account?" : "New to Dojo Journal?"}{" "}
          <Link to={isRegister ? "/login" : "/register"}>
            {isRegister ? "Sign in" : "Create an account"}
          </Link>
        </p>
        {!isRegister && !isResetRequest && !isResetConfirm && (
          <p className="auth-switch">
            <Link to="/forgot-password">Forgot your password?</Link>
          </p>
        )}
      </section>
    </main>
  );
}

export default AuthForm;
