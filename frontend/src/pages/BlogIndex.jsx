import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import BlogList from "../components/blog/BlogList";
import { postsUrl } from "../api";
import useFetch from "../useFetch";

function BlogIndex() {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get("q") || "";
  const [searchDraft, setSearchDraft] = useState(search);
  const category = searchParams.get("category") || "";
  const page = Math.max(1, Number.parseInt(searchParams.get("page"), 10) || 1);
  const query = searchParams.toString();
  const { data, error, isPending } = useFetch(
    postsUrl(query ? `?${query}` : "")
  );
  const posts = data?.posts || [];
  const totalPages = Math.max(1, data?.pages || 1);

  useEffect(() => setSearchDraft(search), [search]);

  const updateFilter = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    next.delete("page");
    setSearchParams(next);
  };

  const changePage = (nextPage) => {
    const next = new URLSearchParams(searchParams);
    if (nextPage > 1) {
      next.set("page", String(nextPage));
    } else {
      next.delete("page");
    }
    setSearchParams(next);
  };

  return (
    <main className="blog-index">
      <header className="blog-index-header">
        <p className="eyebrow">DOJO JOURNAL</p>
        <h1>Stories from our writers</h1>
        <p>Ideas, perspectives, and stories from the Dojo community.</p>
      </header>

      <form
        className="post-filters"
        onSubmit={(event) => {
          event.preventDefault();
          updateFilter("q", event.currentTarget.elements.search.value.trim());
        }}
      >
        <label htmlFor="post-search">Search stories</label>
        <input
          value={searchDraft}
          onChange={(event) => setSearchDraft(event.target.value)}
          id="post-search"
          name="search"
          placeholder="Title, excerpt, or tag"
          type="search"
        />
        <label htmlFor="post-category">Category</label>
        <select
          id="post-category"
          onChange={(event) => updateFilter("category", event.target.value)}
          value={category}
        >
          <option value="">All categories</option>
          {(data?.categories || []).map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
        <button type="submit">Search</button>
        {(search || category) && (
          <button
            onClick={() => setSearchParams(new URLSearchParams())}
            type="button"
          >
            Clear filters
          </button>
        )}
      </form>

      {isPending && (
        <p className="blog-index-state" role="status">
          Loading published stories...
        </p>
      )}
      {error && (
        <p className="blog-index-state blog-index-error" role="alert">
          Could not load published stories: {error}
        </p>
      )}
      {!isPending && !error && posts.length === 0 && (
        <div className="blog-empty-state">
          <h2>{search || category ? "No matching stories" : "No stories published yet"}</h2>
          <p>
            {search || category
              ? "Try changing or clearing your filters."
              : "Sign in to share the first story with the community."}
          </p>
          {(search || category) && (
            <button onClick={() => setSearchParams(new URLSearchParams())} type="button">
              Clear filters
            </button>
          )}
          {!search && !category && <Link to="/register">Become a writer</Link>}
        </div>
      )}
      {!isPending && !error && posts.length > 0 && (
        <>
          <BlogList blogs={posts} title="Latest stories" />
          <nav className="pagination" aria-label="Story pages">
            <button
              disabled={page <= 1}
              onClick={() => changePage(page - 1)}
              type="button"
            >
              Previous
            </button>
            <span>
              Page {data.page} of {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => changePage(page + 1)}
              type="button"
            >
              Next
            </button>
          </nav>
        </>
      )}
    </main>
  );
}

export default BlogIndex;
