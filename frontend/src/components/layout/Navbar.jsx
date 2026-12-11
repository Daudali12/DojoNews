import { Link, useLocation } from "react-router-dom";
import { useState } from "react";
import { useAuth } from "../../context/AuthContext";

function Navbar() {
  const { pathname, search } = useLocation();
  const { user, authError, logout } = useAuth();
  const [logoutError, setLogoutError] = useState("");
  const currentCategory = new URLSearchParams(search).get("category") || "all";
  const isHomeCategory = (category) => pathname === "/news" && currentCategory === category;
  const isBlogPage = pathname === "/blogs" || pathname.startsWith("/blogs/");
  const todayLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  })
    .format(new Date())
    .toUpperCase();

  const handleLogout = async () => {
    setLogoutError("");
    try {
      await logout();
    } catch (error) {
      setLogoutError(error.message);
    }
  };

  return (
    <header className="site-header">
      <div className="utility-bar">
        <div className="utility-bar-inner">
          <span className="utility-badge">
            <span className="utility-dot" aria-hidden="true" />
            INDEPENDENT JOURNALISM · GLOBAL PERSPECTIVES
          </span>
          <span className="utility-date">{todayLabel}</span>
        </div>
      </div>

      <div className="masthead">
        <Link className="brand" to="/news" aria-label="Dojo News home">
          <svg
            className="brand-mark"
            viewBox="0 0 48 48"
            aria-hidden="true"
            focusable="false"
          >
            <defs>
              <linearGradient id="dojo-mark-gradient" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#153d58" />
                <stop offset="1" stopColor="#0e283d" />
              </linearGradient>
            </defs>
            <rect width="48" height="48" rx="14" fill="url(#dojo-mark-gradient)" />
            <path
              d="M11 10h10.5C30.4 10 37 15.4 37 24s-6.6 14-15.5 14H11V10Zm7 7v14h3.5c4.4 0 7.5-2.5 7.5-7s-3.1-7-7.5-7H18Z"
              fill="#fff"
              fillRule="evenodd"
            />
            <circle cx="35" cy="12" r="3" fill="#e05d44" />
          </svg>
          <span className="brand-text">
            <span className="brand-name">
              <span className="brand-name-main">DOJO</span>
              <span className="brand-name-accent">NEWS</span>
            </span>
            <span className="brand-subline">A CLEARER VIEW OF WHAT MATTERS</span>
          </span>
        </Link>

        <p className="masthead-note">The world, in context.</p>

        <div className="masthead-actions">
          <Link className="masthead-search-link" to="/blogs">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span>Search the journal</span>
          </Link>
          <Link className="write-link" to="/dashboard/posts/new">
            <span className="write-link-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" focusable="false">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" />
              </svg>
            </span>
            <span>Write a story</span>
          </Link>
        </div>
      </div>

      <nav className="category-nav" aria-label="News categories">
        <span className="nav-explore-label" aria-hidden="true">EXPLORE</span>
        <Link
          aria-current={isHomeCategory("all") ? "page" : undefined}
          className={isHomeCategory("all") ? "is-active" : ""}
          to="/news"
        >
          Top stories
        </Link>
        <Link
          aria-current={isHomeCategory("politics") ? "page" : undefined}
          className={isHomeCategory("politics") ? "is-active" : ""}
          to="/news?category=politics"
        >
          Politics
        </Link>
        <Link
          aria-current={isHomeCategory("ai") ? "page" : undefined}
          className={isHomeCategory("ai") ? "is-active" : ""}
          to="/news?category=ai"
        >
          AI
        </Link>
        <Link
          aria-current={isHomeCategory("cybersecurity") ? "page" : undefined}
          className={isHomeCategory("cybersecurity") ? "is-active" : ""}
          to="/news?category=cybersecurity"
        >
          Cybersecurity
        </Link>
        <Link
          aria-current={isHomeCategory("markets") ? "page" : undefined}
          className={isHomeCategory("markets") ? "is-active" : ""}
          to="/news?category=markets"
        >
          Markets
        </Link>
        <Link
          aria-current={isBlogPage ? "page" : undefined}
          className={isBlogPage ? "is-active" : ""}
          to="/blogs"
        >
          Stories
        </Link>
        {user ? (
          <div className="nav-auth-group">
            {user.role === "admin" && (
              <Link
                className={`nav-blog-link${pathname.startsWith("/admin") ? " is-active" : ""}`}
                to="/admin/sources"
              >
                Admin
              </Link>
            )}
            <Link
              className={`nav-blog-link${pathname.startsWith("/dashboard/posts") ? " is-active" : ""}`}
              to="/dashboard/posts"
            >
              My stories
            </Link>
            <Link
              className={`nav-blog-link${pathname.startsWith("/dashboard/agent") ? " is-active" : ""}`}
              to="/dashboard/agent"
            >
              Newsroom assistant
            </Link>
            <button className="nav-auth-button" onClick={handleLogout} type="button">
              Sign out
            </button>
          </div>
        ) : (
          <div className="nav-auth-group">
            <Link className="nav-blog-link" to="/login">
              Sign in
            </Link>
          </div>
        )}
      </nav>
      {(authError || logoutError) && (
        <p className="nav-error" role="alert">
          {authError || logoutError}
        </p>
      )}
    </header>
  );
}

export default Navbar;
