import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch, dashboardPostsUrl } from "./api";
import { useAuth } from "./AuthContext";

function WriterPosts() {
  const { csrfToken } = useAuth();
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  const loadPosts = useCallback(async () => {
    setError("");
    const response = await apiFetch(dashboardPostsUrl());
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Could not load your stories.");
    }
    setPosts(result);
  }, []);

  useEffect(() => {
    let active = true;
    loadPosts()
      .catch((requestError) => {
        if (active) {
          setError(requestError.message);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [loadPosts]);

  const unpublish = async (postId) => {
    setError("");
    try {
      const response = await apiFetch(
        dashboardPostsUrl(`/${encodeURIComponent(postId)}/unpublish`),
        {
          method: "POST",
          headers: { "X-CSRF-Token": csrfToken },
        }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Could not unpublish this story.");
      }
      await loadPosts();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  return (
    <main className="writer-dashboard">
      <header className="writer-dashboard-header">
        <div>
          <p className="eyebrow">WRITER WORKSPACE</p>
          <h1>Your stories</h1>
          <p>Draft, preview, publish, and revise your writing.</p>
        </div>
        <Link className="primary-link" to="/dashboard/posts/new">
          Write a story
        </Link>
      </header>

      {error && <p className="form-error" role="alert">{error}</p>}
      {isLoading && <p role="status">Loading your stories...</p>}
      {!isLoading && !error && posts.length === 0 && (
        <section className="writer-empty-state">
          <h2>Start your first story</h2>
          <p>Your drafts stay private until you publish them.</p>
          <Link to="/dashboard/posts/new">Create a draft</Link>
        </section>
      )}
      {!isLoading && posts.length > 0 && (
        <div className="writer-post-list">
          {posts.map((post) => (
            <article className="writer-post-card" key={post.id}>
              <div>
                <span className={`post-status post-status-${post.status}`}>
                  {post.status}
                </span>
                <h2>{post.title || "Untitled draft"}</h2>
                <p>{post.category}</p>
              </div>
              <div className="writer-post-actions">
                {post.status === "published" && (
                  <Link to={`/blogs/${encodeURIComponent(post.slug)}`}>View live</Link>
                )}
                <Link to={`/dashboard/posts/${encodeURIComponent(post.id)}/edit`}>
                  Edit
                </Link>
                {post.status === "published" && (
                  <button
                    onClick={() => unpublish(post.id)}
                    type="button"
                  >
                    Unpublish
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}

export default WriterPosts;
