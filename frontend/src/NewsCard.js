import React, { useState } from "react";
import worldImage from "./assets/news/world.svg";
import aiImage from "./assets/news/ai.svg";
import marketsImage from "./assets/news/markets.svg";
import pakistanImage from "./assets/news/pakistan.svg";

const fallbackImages = {
  top: worldImage,
  ai: aiImage,
  markets: marketsImage,
  pakistan: pakistanImage,
};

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

function newsSearchUrl(article) {
  const query = [article.title, article.source]
    .filter(Boolean)
    .join(" ");
  return `https://news.google.com/search?q=${encodeURIComponent(query)}`;
}

function NewsCard({ article, imageCategory = "top", featured = false }) {
  const [failedImageUrl, setFailedImageUrl] = useState(null);
  const direction = article.language === "ur" ? "rtl" : "ltr";
  const imageUnavailable =
    !article.imageUrl || failedImageUrl === article.imageUrl;
  const fallbackImage = fallbackImages[imageCategory] || worldImage;

  return (
    <article
      className={`news-card${featured ? " news-card--featured" : ""}`}
      dir={direction}
    >
      <img
        className={`news-card-image${imageUnavailable ? " news-card-image--illustration" : ""}`}
        src={imageUnavailable ? fallbackImage : article.imageUrl}
        alt=""
        loading="lazy"
        data-image-fallback={imageUnavailable ? "true" : undefined}
        onError={() => {
          if (!imageUnavailable && article.imageUrl) {
            setFailedImageUrl(article.imageUrl);
          }
        }}
      />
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
          href={newsSearchUrl(article)}
          target="_blank"
          rel="noopener noreferrer"
        >
          Find this story <span aria-hidden="true">&rarr;</span>
        </a>
      </div>
    </article>
  );
}

export default NewsCard;
