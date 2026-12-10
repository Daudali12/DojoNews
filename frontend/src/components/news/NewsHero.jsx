import React from "react";
import { Link } from "react-router-dom";
import NewsCard from "./NewsCard";

function NewsHero({ leadArticle, briefingArticles, isLoading, newsError }) {
  return (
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
  );
}

export default NewsHero;
