import React from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function RequireAdmin({ children }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <p role="status">Checking your sign-in...</p>;
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (user.role !== "admin") {
    return (
      <main className="auth-page">
        <section className="auth-card" aria-labelledby="admin-access-heading">
          <h1 id="admin-access-heading">Administrator access required</h1>
          <p>Source management is available to administrators only.</p>
          <Link to="/dashboard/posts">Return to your stories</Link>
        </section>
      </main>
    );
  }
  return children;
}

export default RequireAdmin;
