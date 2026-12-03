import React from "react";
import { Link } from "react-router-dom";

const BlogList = ({ blogs, title }) => {
  return (
    <section className="blog-list" aria-labelledby="blog-list-title">
      <h2 className="blog-list-title" id="blog-list-title">
        {title}
      </h2>
      {blogs.map((blog) => {
        const excerpt = typeof blog.body === "string" ? blog.body.trim() : "";
        const summary =
          excerpt.length > 180 ? `${excerpt.slice(0, 177).trimEnd()}...` : excerpt;

        return (
          <article className="blog-preview" key={blog.id}>
            <Link to={`/blogs/${encodeURIComponent(blog.id)}`}>
              <p className="blog-author">Written by {blog.author}</p>
              <h3>{blog.title}</h3>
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
