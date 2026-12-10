import React from "react";
import { Link } from "react-router-dom";

function WriterStoriesSection({
  stories,
  isLoading,
  error,
  page,
  pages,
  storyBackTo,
  onPageChange,
}) {
  return (
    <section className="home-writer-stories" aria-labelledby="writer-stories-title" aria-busy={isLoading}>
      <div className="section-heading">
        <div>
          <p className="eyebrow">DOJO JOURNAL</p>
          <h2 id="writer-stories-title">Latest stories</h2>
        </div>
        <Link to="/blogs">
          All stories <span aria-hidden="true">&rarr;</span>
        </Link>
      </div>
      {stories.length ? (
        <div className="writer-story-grid">
          {stories.map((post) => (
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
        <p className="feed-notice" role={error ? "alert" : "status"}>
          {isLoading
            ? "Loading published stories..."
            : error
              ? `Could not load published stories: ${error}`
              : "No stories published yet."}
        </p>
      )}
      {pages > 1 && (
        <nav className="pagination" aria-label="Homepage story pages">
          <button
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            type="button"
          >
            Previous
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button
            disabled={page >= pages}
            onClick={() => onPageChange(page + 1)}
            type="button"
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}

export default WriterStoriesSection;
