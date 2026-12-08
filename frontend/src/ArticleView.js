import React from "react";
import MarkdownBody from "./MarkdownBody";

function safeExternalUrl(value) {
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol)) {
      return url.href;
    }
  } catch {}
  return null;
}

export default function ArticleView({ article, isPreview = false }) {
  const safeCover = safeExternalUrl(article.cover);
  const HeadingTag = isPreview ? "h2" : "h1";
  const lead = article.excerpt || (isPreview && article.body ? article.body.slice(0, 240) : "");
  const formattedDate = article.publishedAt && !Number.isNaN(new Date(article.publishedAt).getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(article.publishedAt))
    : isPreview
      ? "Draft preview"
      : "";

  return (
    <article className="article-view">
      {safeCover && (
        <div className="story-cover article-cover">
          <img src={safeCover} alt="" />
          <HeadingTag className="story-cover-title article-headline article-headline--cover">
            {article.title || "Untitled story"}
          </HeadingTag>
        </div>
      )}
      <div className="article-kicker-row">
        {article.category && <p className="post-category">{article.category}</p>}
        {article.aiGenerated && (
          <div className="ai-article-meta">
            <p className="ai-generated-label">AI-generated article</p>
            {article.modelMetadata?.provider && (
              <span className="model-meta-chip">
                Generated with {article.modelMetadata.provider}
                {article.modelMetadata.model ? ` · ${article.modelMetadata.model}` : ""}
              </span>
            )}
          </div>
        )}
      </div>
      {!safeCover && (
        <HeadingTag className="article-headline">
          {article.title || "Untitled story"}
        </HeadingTag>
      )}
      <div className="article-byline-row">
        {article.author && <p className="blog-author">Written by {article.author}</p>}
        {formattedDate && (
          <time dateTime={article.publishedAt || undefined}>
            {formattedDate}
          </time>
        )}
      </div>
      {lead && <p className="post-lead">{lead}</p>}
      <div className="post-body">
        <MarkdownBody>{article.body}</MarkdownBody>
      </div>
      {article.sources?.length > 0 && (
        <aside className="source-links" aria-labelledby={isPreview ? undefined : "source-links-title"}>
          {isPreview ? <h3>Supporting sources</h3> : <h2 id="source-links-title">Supporting sources</h2>}
          <ul>
            {article.sources.map((source) => {
              const href = safeExternalUrl(source.url);
              return (
                <li key={source.id || source.url}>
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer">
                      {source.publisher || "Original source"}: {source.headline}
                    </a>
                  ) : (
                    <span>{source.publisher || "Original source"}: {source.headline}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </aside>
      )}
      {article.tags?.length > 0 && (
        <div className="post-tags" aria-label="Story tags">
          {article.tags.map((tag) => (
            <span className="tag-chip" key={tag}>#{tag}</span>
          ))}
        </div>
      )}
    </article>
  );
}

