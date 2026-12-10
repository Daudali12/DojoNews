import React, { useEffect, useState } from "react";
import { API_BASE_URL, apiFetch, postsUrl } from "../api";
import { useLocation, useSearchParams } from "react-router-dom";
import NewsHero from "../components/news/NewsHero";
import NewsGrid from "../components/news/NewsGrid";
import WriterStoriesSection from "../components/news/WriterStoriesSection";
import Footer from "../components/layout/Footer";

const categories = [
  { id: "all", title: "All topics" },
  { id: "politics", title: "Politics" },
  { id: "ai", title: "AI" },
  { id: "cybersecurity", title: "Cybersecurity" },
  { id: "markets", title: "Markets" },
];

function HomePage() {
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

      <NewsHero
        leadArticle={leadArticle}
        briefingArticles={briefingArticles}
        isLoading={isLoading}
        newsError={newsError}
      />

      <NewsGrid
        articles={gridArticles}
        isLoading={isLoading}
        newsError={newsError}
      />

      <WriterStoriesSection
        stories={writerStories}
        isLoading={storiesLoading}
        error={storiesError}
        page={storiesPage}
        pages={writerStoriesPages}
        storyBackTo={storyBackTo}
        onPageChange={changeStoriesPage}
      />

      <Footer />
    </main>
  );
}

export default HomePage;
