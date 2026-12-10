import React, { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { apiFetch, dashboardPostsUrl } from "../api";
import { useAuth } from "../context/AuthContext";

function WriterPosts() {
  const { csrfToken } = useAuth();
  const location = useLocation();
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(location.state?.notice || "");
  const publishedPost = location.state?.publishedPost;
  const [isLoading, setIsLoading] = useState(true);
  const [confirmUnpublishPost, setConfirmUnpublishPost] = useState(null);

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
    setNotice("");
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
      setNotice("Story unpublished and moved to drafts.");
      setConfirmUnpublishPost(null);
    } catch (requestError) {
      setError(requestError.message);
      setConfirmUnpublishPost(null);
    }
  };

  useEffect(() => {
    if (!confirmUnpublishPost) return undefined;
    const dismissOnEscape = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setConfirmUnpublishPost(null);
      }
    };
    window.addEventListener("keydown", dismissOnEscape);
    return () => window.removeEventListener("keydown", dismissOnEscape);
  }, [confirmUnpublishPost]);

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
      {notice && (
        <p className="admin-notice" role="status">
          {notice}{publishedPost && <> <Link to={publishedPost.url}>View “{publishedPost.title}” live</Link></>}
        </p>
      )}
      {isLoading && <p className="status-banner" role="status">Loading your stories...</p>}
      {!isLoading && !error && posts.length === 0 && (
        <section className="writer-empty-state">
          <h2>Start your first story</h2>
          <p>Your drafts stay private until you publish them.</p>
          <Link className="primary-link" to="/dashboard/posts/new">Create a draft</Link>
        </section>
      )}
      {!isLoading && posts.length > 0 && (
        <div className="writer-post-list">
          {posts.map((post) => (
            <article className="writer-post-card" key={post.id}>
              <div>
                <div className="writer-card-badges">
                  <span className={`post-status post-status-${post.status}`}>
                    {post.status}
                  </span>
                  <span className="writer-card-category">{post.category}</span>
                </div>
                <h2>{post.title || "Untitled draft"}</h2>
                <p>
                  {post.updatedAt
                    ? `Updated ${new Date(post.updatedAt).toLocaleDateString()}`
                    : "Draft"}
                  {post.status === "archived"
                    ? " · Archived by an admin (only an admin can restore to draft)"
                    : ""}
                </p>
              </div>
              <div className="writer-post-actions">
                {post.status === "published" && (
                  <Link to={`/blogs/${encodeURIComponent(post.slug)}`}>View live</Link>
                )}
                {post.status !== "archived" && (
                  <Link to={`/dashboard/posts/${encodeURIComponent(post.id)}/edit`}>
                    Edit
                  </Link>
                )}
                {post.status === "published" && (
                  <button
                    onClick={() => setConfirmUnpublishPost(post)}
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

      {confirmUnpublishPost && (
        <div className="modal-backdrop" role="presentation" onClick={() => setConfirmUnpublishPost(null)}>
          <div
            aria-labelledby="unpublish-dialog-title"
            aria-modal="true"
            className="confirm-dialog"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <h2 id="unpublish-dialog-title">Unpublish story?</h2>
            <p>
              “{confirmUnpublishPost.title || "Untitled"}” will be removed from public pages, search, and the sitemap, and moved back to your private drafts.
            </p>
            <div className="confirm-dialog-actions">
              <button className="btn-secondary" autoFocus onClick={() => setConfirmUnpublishPost(null)} type="button">
                Cancel
              </button>
              <button className="btn-danger" onClick={() => unpublish(confirmUnpublishPost.id)} type="button">
                Confirm unpublish
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default WriterPosts;
