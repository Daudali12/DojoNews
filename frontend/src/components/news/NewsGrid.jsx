import React from "react";
import NewsCard from "./NewsCard";

function NewsGrid({ articles, isLoading, newsError }) {
  return (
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
      {articles.length > 0 ? (
        <div className="news-grid">
          {articles.map((article) => (
            <NewsCard key={article.id} article={article} imageCategory={article.category} />
          ))}
        </div>
      ) : (
        <p className="feed-notice" role={newsError ? "alert" : "status"}>
          {isLoading
            ? "Loading latest news..."
            : newsError || "No fresh headlines found."}
        </p>
      )}
    </section>
  );
}

export default NewsGrid;
