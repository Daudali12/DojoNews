import React from "react";
import { Link, useLocation } from "react-router-dom";

const BlogList = ({ blogs, title }) => {
  const location = useLocation();
  const backTo = `${location.pathname}${location.search}`;

  return (
    <section className="blog-list" aria-labelledby="blog-list-title">
      <h2 className="blog-list-title" id="blog-list-title">
        {title}
      </h2>
      {blogs.map((blog) => {
        const excerpt =
          typeof blog.excerpt === "string" && blog.excerpt.trim()
            ? blog.excerpt.trim()
            : typeof blog.body === "string"
              ? blog.body.trim()
              : "";
        const summary =
          excerpt.length > 180 ? `${excerpt.slice(0, 177).trimEnd()}...` : excerpt;

        return (
          <article className="blog-preview" key={blog.id}>
            <Link
              state={{ backTo }}
              to={`/blogs/${encodeURIComponent(blog.slug || blog.id)}`}
            >
              {blog.cover && (
                <div className="story-cover story-card-cover">
                  <img src={blog.cover} alt="" />
                  <h3 className="story-cover-title">{blog.title}</h3>
                </div>
              )}
              <p className="blog-author">Written by {blog.author}</p>
              {blog.aiGenerated && (
                <div className="ai-article-meta">
                  <p className="ai-generated-label">AI-generated article</p>
                  {blog.modelMetadata?.provider && (
                    <span className="model-meta-chip">
                      {blog.modelMetadata.provider}{blog.modelMetadata.model ? ` · ${blog.modelMetadata.model}` : ""}
                    </span>
                  )}
                </div>
              )}
              {!blog.cover && <h3>{blog.title}</h3>}
              {blog.category && <p className="post-category">{blog.category}</p>}
              {summary && <p className="blog-excerpt">{summary}</p>}
              <span className="blog-read-more">Read story &rarr;</span>
            </Link>
          </article>
        );
      })}
    </section>
  );
};

export default BlogList;
