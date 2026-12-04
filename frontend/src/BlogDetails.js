import React from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import useFetch from "./useFetch";
import { postsUrl } from "./api";
import MarkdownBody from "./MarkdownBody";

const BlogDetails = () => {
  const { slug } = useParams();
  const location = useLocation();
  const { data: blog, error, isPending } = useFetch(
    postsUrl(`/${encodeURIComponent(slug)}`)
  );
  const backTo = location.state?.backTo || "/blogs";

  return (
    <main className="blog-details">
      {isPending && <p role="status">Loading story...</p>}
      {error && <p role="alert">Could not load this story: {error}</p>}
      {blog && (
        <article>
          <Link className="back-link" to={backTo}>Back to stories</Link>
          {blog.cover && <img className="post-cover" src={blog.cover} alt="" />}
          <p className="post-category">{blog.category}</p>
          {blog.aiGenerated && (
            <div className="ai-article-meta">
              <p className="ai-generated-label">AI-generated article</p>
              {blog.modelMetadata?.provider && (
                <span className="model-meta-chip">
                  Generated with {blog.modelMetadata.provider}{blog.modelMetadata.model ? ` · ${blog.modelMetadata.model}` : ""}
                </span>
              )}
            </div>
          )}
          <h1>{blog.title}</h1>
          <p className="blog-author">Written by {blog.author}</p>
          {blog.publishedAt && (
            <time dateTime={blog.publishedAt}>
              {new Date(blog.publishedAt).toLocaleDateString()}
            </time>
          )}
          {blog.excerpt && <p className="post-lead">{blog.excerpt}</p>}
          <div className="post-body"><MarkdownBody>{blog.body}</MarkdownBody></div>
          {blog.sources?.length > 0 && (
            <aside className="source-links" aria-labelledby="source-links-title">
              <h2 id="source-links-title">Supporting sources</h2>
              <ul>
                {blog.sources.map((source) => (
                  <li key={source.id}>
                    <a href={source.url} target="_blank" rel="noopener noreferrer">
                      {source.publisher || "Original source"}: {source.headline}
                    </a>
                  </li>
                ))}
              </ul>
            </aside>
          )}
          {blog.tags?.length > 0 && (
            <p className="post-tags">Tags: {blog.tags.join(", ")}</p>
          )}
        </article>
      )}
    </main>
  );
};

export default BlogDetails;
