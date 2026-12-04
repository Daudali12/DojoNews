import React, { useEffect, useState } from "react";
import NewsCard from "./NewsCard";
import {
  API_BASE_URL,
  API_CONFIGURATION_ERROR,
  apiFetch,
} from "./api";
import { Link } from "react-router-dom";

const sections = [
  { id: "top", title: "World headlines", label: "TOP STORIES" },
  { id: "ai", title: "AI & technology", label: "AI / TECHNOLOGY" },
  { id: "markets", title: "Markets & business", label: "MARKETS" },
  { id: "pakistan", title: "Pakistan", label: "PAKISTAN" },
];

const languages = [
  { value: "en,ur", label: "English + Urdu" },
  { value: "en", label: "English" },
  { value: "ur", label: "Urdu" },
];

function Home() {
  const [language, setLanguage] = useState("en,ur");
  const [feeds, setFeeds] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [latestPosts, setLatestPosts] = useState([]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);

    Promise.all(
      sections.map(async (section) => {
        try {
          if (!API_BASE_URL) {
            throw new Error(API_CONFIGURATION_ERROR);
          }

          const url = new URL(`${API_BASE_URL}/api/news`);
          url.searchParams.set("section", section.id);
          url.searchParams.set("language", language);

          const response = await apiFetch(url, { signal: controller.signal });
          const result = await response.json();
          if (!response.ok) {
            throw new Error(result.error || "Could not load these headlines.");
          }

          return [section.id, { articles: result.articles, error: null }];
        } catch (error) {
          if (controller.signal.aborted) {
            return null;
          }
          return [section.id, { articles: [], error: error.message }];
        }
      })
    ).then(async (results) => {
      if (controller.signal.aborted) {
        return;
      }

      setFeeds(Object.fromEntries(results.filter(Boolean)));
      try {
        const postsUrl = new URL(`${API_BASE_URL}/api/posts`);
        postsUrl.searchParams.set("limit", "4");
        const response = await apiFetch(postsUrl, { signal: controller.signal });
        const result = await response.json();
        if (response.ok) setLatestPosts(result.posts || []);
      } catch (error) {
        if (!controller.signal.aborted) setLatestPosts([]);
      }
      setIsLoading(false);
    });

    return () => controller.abort();
  }, [language]);

  const leadArticle = feeds.top?.articles?.[0] || feeds.ai?.articles?.[0];
  const leadImageCategory = feeds.top?.articles?.[0] ? "top" : "ai";
  const leadError = feeds.top?.error || feeds.ai?.error;
  const isUrduOnly = language === "ur";

  return (
    <main className="news-home" dir={isUrduOnly ? "rtl" : "ltr"}>
      <div className="news-toolbar">
        <div>
          <p className="eyebrow">YOUR DAILY GLOBAL BRIEFING</p>
          <h1 className="news-tagline">
            <span className="news-tagline-track">
              <span className="news-tagline-copy">
                News that moves the world.
              </span>
              <span className="news-tagline-copy" aria-hidden="true">
                News that moves the world.
              </span>
            </span>
          </h1>
          <p className="toolbar-copy">
            AI, international markets and the stories shaping today.
          </p>
        </div>
        <label className="language-control">
          <span>Edition</span>
          <select
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
          >
            {languages.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="breaking-strip">
        <span className="breaking-label">THE BRIEF</span>
        <span>
          Curated headlines from the world of technology, business and beyond
        </span>
      </div>

      <section
        className="lead-section"
        id="top-stories"
        aria-labelledby="lead-heading"
      >
        <div className="section-heading">
          <div>
            <p className="eyebrow">EDITOR'S PICK</p>
            <h2 id="lead-heading">Top story</h2>
          </div>
          <span className="section-kicker">GLOBAL / TODAY</span>
        </div>
        {leadArticle ? (
          <NewsCard
            article={leadArticle}
            imageCategory={leadImageCategory}
            featured
          />
        ) : (
          <div className="lead-placeholder">
            <div className="placeholder-mark" aria-hidden="true">
              DN
            </div>
            <p className="eyebrow">LIVE NEWS FEED</p>
            <h2>
              {isLoading
                ? "Loading headlines..."
                : leadError || "No headlines are available right now."}
            </h2>
            <p>
              Add a free NewsData.io API key to the backend to load current
              headlines. Free-plan stories may be delayed.
            </p>
          </div>
        )}
      </section>

      <div className="news-section-grid">
        {sections.slice(1).map((section) => {
          const feed = feeds[section.id];
          return (
            <section
              className="news-section"
              id={`${section.id}-news`}
              key={section.id}
              aria-labelledby={`${section.id}-heading`}
            >
              <div className="section-heading">
                <div>
                  <p className="eyebrow">{section.label}</p>
                  <h2 id={`${section.id}-heading`}>{section.title}</h2>
                </div>
                <span className="section-arrow" aria-hidden="true">
                  &rarr;
                </span>
              </div>
              {feed?.error ? (
                <p className="feed-notice" role="status">
                  {feed.error}
                </p>
              ) : feed?.articles?.length ? (
                <div className="news-grid">
                  {feed.articles.slice(0, 3).map((article) => (
                    <NewsCard
                      key={article.id}
                      article={article}
                      imageCategory={section.id}
                    />
                  ))}
                </div>
              ) : (
                <p className="feed-notice" role="status">
                  {isLoading ? "Loading headlines..." : "No articles found."}
                </p>
              )}
            </section>
          );
        })}
      </div>

      <section className="home-latest-stories" aria-labelledby="latest-stories-title">
        <div className="section-heading">
          <div><p className="eyebrow">DOJO JOURNAL</p><h2 id="latest-stories-title">Latest stories</h2></div>
          <Link to="/blogs">All stories <span aria-hidden="true">→</span></Link>
        </div>
        {latestPosts.length > 0 ? (
          <div className="news-grid">
            {latestPosts.map((post) => (
              <article className="home-story-card" key={post.id}>
                <p className="post-category">{post.category}</p>
                <h3><Link to={`/blogs/${encodeURIComponent(post.slug)}`}>{post.title}</Link></h3>
                <p>{post.excerpt}</p>
                <Link className="read-story" to={`/blogs/${encodeURIComponent(post.slug)}`}>Read story <span aria-hidden="true">→</span></Link>
              </article>
            ))}
          </div>
        ) : (
          <p className="feed-notice" role="status">{isLoading ? "Loading published stories…" : "No published stories yet."}</p>
        )}
      </section>

      <footer className="news-footer">
        <span>DOJO NEWS</span>
        <span>Headlines link to their original publishers.</span>
      </footer>
    </main>
  );
}

export default Home;
