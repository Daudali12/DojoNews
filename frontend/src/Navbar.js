import { Link, useLocation } from "react-router-dom";
import { useState } from "react";
import { useAuth } from "./AuthContext";

function Navbar() {
  const { pathname, hash } = useLocation();
  const { user, authError, logout } = useAuth();
  const [logoutError, setLogoutError] = useState("");
  const currentHash = pathname === "/" ? hash : "";
  const isBlogPage = pathname === "/blogs" || pathname.startsWith("/blogs/");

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
      <div className="masthead">
        <Link className="brand" to="/" aria-label="Dojo News home">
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
            <rect width="48" height="48" rx="15" fill="url(#dojo-mark-gradient)" />
            <path
              d="M11 10h10.5C30.4 10 37 15.4 37 24s-6.6 14-15.5 14H11V10Zm7 7v14h3.5c4.4 0 7.5-2.5 7.5-7s-3.1-7-7.5-7H18Z"
              fill="#fff"
              fillRule="evenodd"
            />
            <circle cx="35" cy="12" r="3" fill="#f28a63" />
          </svg>
          <span className="brand-name">
            <span className="brand-name-main">DOJO</span>
            <span className="brand-name-accent">NEWS</span>
          </span>
        </Link>
        <p className="masthead-note">A clearer view of what matters.</p>
        <Link className="write-link" to="/dashboard/posts/new">
          <span className="write-link-icon" aria-hidden="true">
            +
          </span>
          <span>Write a story</span>
        </Link>
      </div>
      <nav className="category-nav" aria-label="News categories">
        <Link
          className={!currentHash && pathname === "/" ? "is-active" : ""}
          to="/"
        >
          Top stories
        </Link>
        <a
          className={currentHash === "#ai-news" ? "is-active" : ""}
          href="/#ai-news"
        >
          AI &amp; Tech
        </a>
        <a
          className={currentHash === "#markets-news" ? "is-active" : ""}
          href="/#markets-news"
        >
          Markets
        </a>
        <a
          className={currentHash === "#top-stories" ? "is-active" : ""}
          href="/#top-stories"
        >
          World
        </a>
        <a
          className={currentHash === "#pakistan-news" ? "is-active" : ""}
          href="/#pakistan-news"
        >
          Pakistan
        </a>
        <Link className={isBlogPage ? "is-active" : ""} to="/blogs">
          Stories
        </Link>
        {user ? (
          <>
            {user.role === "admin" && (
              <Link
                className={`nav-blog-link${pathname.startsWith("/admin") ? " is-active" : ""}`}
                to="/admin/sources"
              >
                Sources
              </Link>
            )}
            <Link
              className={`nav-blog-link${pathname.startsWith("/dashboard") ? " is-active" : ""}`}
              to="/dashboard/posts"
            >
              My stories
            </Link>
            <button className="nav-auth-button" onClick={handleLogout} type="button">
              Sign out
            </button>
          </>
        ) : (
          <Link className="nav-blog-link" to="/login">Sign in</Link>
        )}
      </nav>
      {(authError || logoutError) && (
        <p className="nav-error" role="alert">{authError || logoutError}</p>
      )}
    </header>
  );
}

export default Navbar;
