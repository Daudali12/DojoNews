import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch, authUrl } from "../api";

const AuthContext = createContext(null);

async function readResponse(response) {
  const text = await response.text();
  let result = {};
  if (text) {
    try {
      result = JSON.parse(text);
    } catch {
      result = {};
    }
  }
  if (!response.ok) {
    const error = new Error(result.error || "The request could not be completed.");
    const retryAfterSeconds = Number(
      result.retryAfterSeconds ?? response.headers.get("Retry-After")
    );
    if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
      error.retryAfterSeconds = retryAfterSeconds;
    }
    throw error;
  }
  return result;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [csrfToken, setCsrfToken] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState("");

  const loadCsrfToken = useCallback(async () => {
    const response = await apiFetch(authUrl("/csrf-token"));
    const result = await readResponse(response);
    setCsrfToken(result.csrfToken);
    return result.csrfToken;
  }, []);

  const refreshSession = useCallback(async () => {
    const response = await apiFetch(authUrl("/me"));
    const result = await readResponse(response);
    setUser(result.user);
    return result.user;
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV === "test") {
      setIsLoading(false);
      return undefined;
    }

    let active = true;
    loadCsrfToken()
      .then(() => refreshSession())
      .then(() => {
        if (active) {
          setAuthError("");
        }
      })
      .catch((error) => {
        if (active) {
          setAuthError(error.message);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [loadCsrfToken, refreshSession]);

  const authenticate = useCallback(
    async (action, credentials) => {
      setAuthError("");
      const token = csrfToken || (await loadCsrfToken());
      const response = await apiFetch(authUrl(`/${action}`), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify(credentials),
      });
      const result = await readResponse(response);
      setUser(result.user);
      setCsrfToken(result.csrfToken);
      setAuthError("");
      return result.user;
    },
    [csrfToken, loadCsrfToken]
  );

  const login = useCallback(
    (credentials) => authenticate("login", credentials),
    [authenticate]
  );

  const register = useCallback(
    (credentials) => authenticate("register", credentials),
    [authenticate]
  );

  const logout = useCallback(async () => {
    setAuthError("");
    const token = csrfToken || (await loadCsrfToken());
    const response = await apiFetch(authUrl("/logout"), {
      method: "POST",
      headers: { "X-CSRF-Token": token },
    });
    if (!response.ok) {
      const result = await readResponse(response);
      throw new Error(result.error || "Could not sign out.");
    }
    setUser(null);
    setCsrfToken("");
    await loadCsrfToken();
  }, [csrfToken, loadCsrfToken]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        authError,
        csrfToken,
        login,
        register,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return context;
}
