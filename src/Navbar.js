import { Link } from "react-router-dom";

function Navbar() {
  return (
    <header className="site-header">
      <div className="masthead">
        <Link className="brand" to="/" aria-label="Dojo News home">
          <span className="brand-mark">D</span>
          <span className="brand-name">
            DOJO<span>NEWS</span>
          </span>
        </Link>
        <p className="masthead-note">A clearer view of what matters.</p>
        <Link className="write-link" to="/create">
          Write a story <span aria-hidden="true">+</span>
        </Link>
      </div>
      <nav className="category-nav" aria-label="News categories">
        <Link to="/">Top stories</Link>
        <a href="/#ai-news">AI &amp; Tech</a>
        <a href="/#markets-news">Markets</a>
        <a href="/#top-stories">World</a>
        <a href="/#pakistan-news">Pakistan</a>
        <Link className="nav-blog-link" to="/addBulk2">
          Blog tools
        </Link>
      </nav>
    </header>
  );
}

export default Navbar;
