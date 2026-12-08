import React, { useEffect, useState } from "react";
import NewsCard from "./NewsCard";
import { API_BASE_URL, apiFetch, postsUrl } from "./api";
import { Link, useLocation, useSearchParams } from "react-router-dom";

const categories = [
  { id: "all", title: "All topics" },
  { id: "politics", title: "Politics" },
  { id: "ai", title: "AI" },
  { id: "cybersecurity", title: "Cybersecurity" },
  { id: "markets", title: "Markets" },
];

function Home() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedCategory = searchParams.get("category") || "all";
  const [category, setCategory] = useState(
    categories.some((item) => item.id === requestedCategory) ? requestedCategory : "all"
  );
  const [articles, setArticles] = useState([]);
  const [newsError, setNewsError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [writerStories, setWriterStories] = useState([]);
  const [storiesError, setStoriesError] = useState("");
  const [storiesLoading, setStoriesLoading] = useState(true);
  const storiesPage = Math.max(1, Number.parseInt(searchParams.get("storiesPage"), 10) || 1);
  const [writerStoriesPages, setWriterStoriesPages] = useState(1);

  useEffect(() => {
    setCategory(
      categories.some((item) => item.id === requestedCategory)
        ? requestedCategory
        : "all"
    );
  }, [requestedCategory]);

  useEffect(() => {
    const controller = new AbortController();
    setStoriesLoading(true);
    setStoriesError("");
    apiFetch(postsUrl(`?limit=3&page=${storiesPage}`), { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load published stories.");
        return result;
      })
      .then((result) => {
        setWriterStories(result.posts || []);
        setWriterStoriesPages(Math.max(1, result.pages || 1));
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setWriterStories([]);
          setStoriesError(error.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setStoriesLoading(false);
      });
    return () => controller.abort();
  }, [storiesPage]);

  useEffect(() => {
    if (storiesLoading || storiesPage <= writerStoriesPages) {
      return;
    }
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (writerStoriesPages > 1) next.set("storiesPage", String(writerStoriesPages));
      else next.delete("storiesPage");
      return next;
    }, { replace: true });
  }, [setSearchParams, storiesLoading, storiesPage, writerStoriesPages]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setNewsError("");
    const url = new URL(`${API_BASE_URL}/api/news`);
    if (category !== "all") url.searchParams.set("category", category);
    url.searchParams.set("limit", "12");
    apiFetch(url, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load these headlines.");
        return result;
      })
      .then((result) => setArticles(result.articles || []))
      .catch((error) => {
        if (!controller.signal.aborted) {
          setArticles([]);
          setNewsError(error.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [category]);

  const leadArticle = articles[0];
  const briefingArticles = articles.slice(1, 4);
  const gridArticles = articles.slice(4);

  const changeCategory = (nextCategory) => {
    setCategory(nextCategory);
    const next = new URLSearchParams(searchParams);
    if (nextCategory === "all") next.delete("category");
    else next.set("category", nextCategory);
    setSearchParams(next, { replace: true });
  };

  const changeStoriesPage = (nextPage) => {
    const next = new URLSearchParams(searchParams);
    if (nextPage > 1) next.set("storiesPage", String(nextPage));
    else next.delete("storiesPage");
    setSearchParams(next);
    const heading = document.getElementById("writer-stories-title");
    if (heading && typeof heading.scrollIntoView === "function") {
      heading.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const storyBackTo = `${location.pathname}${location.search}`;

  return (
    <main className="news-home">
      <section className="news-toolbar" aria-label="Daily briefing header">
        <div>
          <p className="eyebrow">YOUR DAILY GLOBAL BRIEFING</p>
          <h1 className="news-tagline">
            <span className="news-tagline-track">
              <span>A considered look at a changing world.</span>
              <span aria-hidden="true">A considered look at a changing world.</span>
            </span>
          </h1>
          <p className="toolbar-copy">
            Global politics, artificial intelligence, cybersecurity and markets — verified over the past 24 hours.
          </p>
        </div>
        <label className="language-control">
          <span>Category</span>
          <select value={category} onChange={(event) => changeCategory(event.target.value)}>
            {categories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
      </section>

      <div className="breaking-strip">
        <span className="breaking-label">THE BRIEF</span>
        <span>Live 24-hour coverage from configured GDELT discovery and publisher RSS feeds</span>
      </div>

      <section className="lead-section" id="top-stories" aria-labelledby="lead-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">EDITOR'S PICK</p>
            <h2 id="lead-heading">Top story</h2>
          </div>
          <span className="section-kicker">GLOBAL / TODAY</span>
        </div>

        <div className="editorial-hero-grid">
          <div className="editorial-hero-lead">
            {leadArticle ? (
              <NewsCard article={leadArticle} imageCategory={leadArticle.category} featured />
            ) : (
              <div className="lead-placeholder">
                <div className="placeholder-mark" aria-hidden="true">DN</div>
                <p className="eyebrow">SOURCE FEED</p>
                <h2>
                  {isLoading
                    ? "Loading headlines..."
                    : newsError || "No fresh headlines are available right now."}
                </h2>
                <p>Headlines appear after the background worker checks configured sources.</p>
              </div>
            )}
          </div>

          <aside className="editors-briefing" aria-label="The Editor's Briefing">
            <p className="eyebrow">THE EDITOR'S BRIEFING</p>
            <h3>A few things to know</h3>
            {briefingArticles.length > 0 ? (
              <ol className="briefing-list">
                {briefingArticles.map((item, index) => (
                  <li key={item.id}>
                    <span className="briefing-num">{String(index + 1).padStart(2, "0")}</span>
                    <div>
                      <a href={item.link} target="_blank" rel="noopener noreferrer">
                        {item.title}
                      </a>
                      <p>{item.source}</p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="briefing-empty">
                {isLoading
                  ? "Gathering fresh stories from configured feeds..."
                  : "Fresh source leads will appear here after the next worker run."}
              </p>
            )}
            <Link className="briefing-journal-callout" to="/blogs">
              <span className="eyebrow">THE DOJO JOURNAL</span>
              <strong>Ideas and stories from our writers &rarr;</strong>
            </Link>
          </aside>
        </div>
      </section>

      <section className="home-latest-stories" aria-labelledby="latest-news-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">LATEST HEADLINES</p>
            <h2 id="latest-news-title">Latest news</h2>
          </div>
          <a href="#top-stories">
            Back to top <span aria-hidden="true">&uarr;</span>
          </a>
        </div>
        {gridArticles.length > 0 ? (
          <div className="news-grid">
            {gridArticles.map((article) => (
              <NewsCard key={article.id} article={article} imageCategory={article.category} />
            ))}
          </div>
        ) : (
          <p className="feed-notice" role={newsError ? "alert" : "status"}>
            {isLoading
              ? "Loading latest news..."
              : newsError || (articles.length > 0 ? "All fresh headlines are highlighted above." : "No fresh headlines found.")}
          </p>
        )}
      </section>

      <section className="home-writer-stories" aria-labelledby="writer-stories-title" aria-busy={storiesLoading}>
        <div className="section-heading">
          <div>
            <p className="eyebrow">DOJO JOURNAL</p>
            <h2 id="writer-stories-title">Latest stories</h2>
          </div>
          <Link to="/blogs">
            All stories <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>
        {writerStories.length ? (
          <div className="writer-story-grid">
            {writerStories.map((post) => (
              <article className="writer-story-card" key={post.id || post.slug}>
                {post.cover && (
                  <div className="story-cover story-card-cover">
                    <img src={post.cover} alt="" />
                    <h3 className="story-cover-title">
                      <Link
                        state={{ backTo: storyBackTo }}
                        to={`/blogs/${encodeURIComponent(post.slug || post.id)}`}
                      >
                        {post.title}
                      </Link>
                    </h3>
                  </div>
                )}
                <div className="writer-story-meta">
                  <p className="eyebrow">{post.category}</p>
                  {post.aiGenerated && (
                    <span className="ai-generated-label">AI-generated article</span>
                  )}
                </div>
                {!post.cover && (
                  <h3>
                    <Link
                      state={{ backTo: storyBackTo }}
                      to={`/blogs/${encodeURIComponent(post.slug || post.id)}`}
                    >
                      {post.title}
                    </Link>
                  </h3>
                )}
                <p>{post.excerpt}</p>
                <div className="writer-story-footer">
                  {post.author && <span className="writer-story-author">{post.author}</span>}
                  <Link
                    className="writer-story-read"
                    state={{ backTo: storyBackTo }}
                    to={`/blogs/${encodeURIComponent(post.slug || post.id)}`}
                  >
                    Read story <span aria-hidden="true">&rarr;</span>
                  </Link>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="feed-notice" role={storiesError ? "alert" : "status"}>
            {storiesLoading
              ? "Loading published stories..."
              : storiesError
                ? `Could not load published stories: ${storiesError}`
                : "No stories published yet."}
          </p>
        )}
        {writerStoriesPages > 1 && (
          <nav className="pagination" aria-label="Homepage story pages">
            <button
              disabled={storiesPage <= 1}
              onClick={() => changeStoriesPage(storiesPage - 1)}
              type="button"
            >
              Previous
            </button>
            <span>
              Page {storiesPage} of {writerStoriesPages}
            </span>
            <button
              disabled={storiesPage >= writerStoriesPages}
              onClick={() => changeStoriesPage(storiesPage + 1)}
              type="button"
            >
              Next
            </button>
          </nav>
        )}
      </section>

      <footer className="news-footer">
        <span>DOJO NEWS · REPORTING WITH CONTEXT</span>
        <span>Headlines link to their original publishers.</span>
      </footer>
    </main>
  );
}

export default Home;
