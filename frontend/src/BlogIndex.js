import React from "react";
import { Link } from "react-router-dom";
import BlogList from "./BlogList";
import { blogsUrl } from "./api";
import useFetch from "./useFetch";

function BlogIndex() {
  const { data: blogs, error, isPending } = useFetch(blogsUrl());

  return (
    <main className="blog-index">
      <header className="blog-index-header">
        <p className="eyebrow">DOJO JOURNAL</p>
        <h1>Stories from our writers</h1>
        <p>Ideas, perspectives, and stories from the Dojo community.</p>
      </header>

      {isPending && (
        <p className="blog-index-state" role="status">
          Loading blog posts...
        </p>
      )}
      {error && (
        <p className="blog-index-state blog-index-error" role="alert">
          Could not load blog posts: {error}
        </p>
      )}
      {!isPending && !error && blogs?.length === 0 && (
        <div className="blog-empty-state">
          <h2>No stories published yet</h2>
          <p>Be the first to share a story with the community.</p>
          <Link to="/create">Write a story</Link>
        </div>
      )}
      {!isPending && !error && blogs?.length > 0 && (
        <BlogList blogs={blogs} title="Latest stories" />
      )}
    </main>
  );
}

export default BlogIndex;
