import React from "react";

function formatPublishedAt(value) {
  if (!value) {
    return "Latest";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Latest";
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function NewsCard({ article, featured = false }) {
  const direction = article.language === "ur" ? "rtl" : "ltr";

  return (
    <article
      className={`news-card${featured ? " news-card--featured" : ""}`}
      dir={direction}
    >
      {article.imageUrl ? (
        <img
          className="news-card-image"
          src={article.imageUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ) : (
        <div
          className="news-card-image news-card-image--empty"
          aria-hidden="true"
        >
          <span>DOJO NEWS</span>
        </div>
      )}
      <div className="news-card-content">
        <div className="news-card-meta">
          <span>{article.source}</span>
          <time dateTime={article.publishedAt || undefined}>
            {formatPublishedAt(article.publishedAt)}
          </time>
        </div>
        <h3>
          <a href={article.link} target="_blank" rel="noopener noreferrer">
            {article.title}
          </a>
        </h3>
        {article.description && <p>{article.description}</p>}
        <a
          className="read-story"
          href={article.link}
          target="_blank"
          rel="noopener noreferrer"
        >
          Read at source <span aria-hidden="true">&rarr;</span>
        </a>
      </div>
    </article>
  );
}

export default NewsCard;
