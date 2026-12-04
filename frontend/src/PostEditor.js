import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiFetch, dashboardPostsUrl, dashboardUploadsUrl } from "./api";
import { useAuth } from "./AuthContext";
import MarkdownBody from "./MarkdownBody";

const blankPost = {
  title: "",
  excerpt: "",
  body: "",
  category: "politics",
  tags: [],
  cover: "",
};

const categories = ["politics", "ai", "cybersecurity", "markets"];

function PostEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { csrfToken } = useAuth();
  const [post, setPost] = useState(null);
  const [content, setContent] = useState(blankPost);
  const [savedContent, setSavedContent] = useState(blankPost);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(Boolean(id));
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const hasChanges = useMemo(
    () => JSON.stringify(content) !== JSON.stringify(savedContent),
    [content, savedContent]
  );

  useEffect(() => {
    if (!id) {
      return;
    }

    let active = true;
    apiFetch(dashboardPostsUrl(`/${encodeURIComponent(id)}`))
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || "Could not load this story.");
        }
        return result;
      })
      .then((result) => {
        if (active) {
          const nextContent = {
            title: result.title || "",
            excerpt: result.excerpt || "",
            body: result.body || "",
            category: result.category || "politics",
            tags: result.tags || [],
            cover: result.cover || "",
          };
          setPost(result);
          setContent(nextContent);
          setSavedContent(nextContent);
          setIsLoading(false);
        }
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.message);
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    if (!hasChanges) {
      return undefined;
    }
    const warnBeforeLeaving = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [hasChanges]);

  const update = (field, value) => {
    setContent((current) => ({ ...current, [field]: value }));
  };

  const request = async (path, options) => {
    const response = await apiFetch(path, options);
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Could not save this story.");
    }
    return result;
  };

  const saveDraft = async () => {
    setError("");
    setIsSaving(true);
    try {
      const result = await request(
        post
          ? dashboardPostsUrl(`/${encodeURIComponent(post.id)}`)
          : dashboardPostsUrl(),
        {
          method: post ? "PATCH" : "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken,
          },
          body: JSON.stringify(content),
        }
      );
      setPost(result);
      setContent({
        title: result.title || "",
        excerpt: result.excerpt || "",
        body: result.body || "",
        category: result.category || "politics",
        tags: result.tags || [],
        cover: result.cover || "",
      });
      setSavedContent({
        title: result.title || "",
        excerpt: result.excerpt || "",
        body: result.body || "",
        category: result.category || "politics",
        tags: result.tags || [],
        cover: result.cover || "",
      });
      if (!id) {
        navigate(`/dashboard/posts/${encodeURIComponent(result.id)}/edit`, {
          replace: true,
        });
      }
      return result;
    } catch (requestError) {
      setError(requestError.message);
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const publish = async () => {
    setError("");
    setIsSaving(true);
    try {
      let savedPost = post;
      if (!savedPost || hasChanges) {
        savedPost = await request(
          savedPost
            ? dashboardPostsUrl(`/${encodeURIComponent(savedPost.id)}`)
            : dashboardPostsUrl(),
          {
            method: savedPost ? "PATCH" : "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CSRF-Token": csrfToken,
            },
            body: JSON.stringify(content),
          }
        );
        setPost(savedPost);
        setContent({
          title: savedPost.title || "",
          excerpt: savedPost.excerpt || "",
          body: savedPost.body || "",
          category: savedPost.category || "politics",
          tags: savedPost.tags || [],
          cover: savedPost.cover || "",
        });
        setSavedContent({
          title: savedPost.title || "",
          excerpt: savedPost.excerpt || "",
          body: savedPost.body || "",
          category: savedPost.category || "politics",
          tags: savedPost.tags || [],
          cover: savedPost.cover || "",
        });
      }

      const publishedPost = await request(
        dashboardPostsUrl(`/${encodeURIComponent(savedPost.id)}/publish`),
        {
          method: "POST",
          headers: { "X-CSRF-Token": csrfToken },
        }
      );
      navigate(`/blogs/${encodeURIComponent(publishedPost.slug)}`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  };

  const uploadCover = async (file) => {
    if (!file) return;
    setError("");
    setIsUploadingCover(true);
    try {
      const response = await apiFetch(dashboardUploadsUrl("/cover"), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "X-CSRF-Token": csrfToken },
        body: await file.arrayBuffer(),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not upload the cover.");
      update("cover", result.url);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsUploadingCover(false);
    }
  };

  if (isLoading) {
    return <p role="status">Loading your story...</p>;
  }

  return (
    <main className="post-editor">
      <header className="post-editor-header">
        <div>
          <p className="eyebrow">WRITER WORKSPACE</p>
          <h1>{post ? "Edit your story" : "Write a story"}</h1>
          {post && <p>Current status: {post.status}</p>}
        </div>
        <Link to="/dashboard/posts">Back to your stories</Link>
      </header>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="editor-preview-layout">
        <form
          className="post-editor-form"
          onSubmit={(event) => {
            event.preventDefault();
            saveDraft();
          }}
        >
          <label htmlFor="post-title">Title</label>
          <input
            id="post-title"
            maxLength="180"
            onChange={(event) => update("title", event.target.value)}
            value={content.title}
          />
          <label htmlFor="post-excerpt">Excerpt</label>
          <textarea
            id="post-excerpt"
            maxLength="400"
            onChange={(event) => update("excerpt", event.target.value)}
            rows="3"
            value={content.excerpt}
          />
          <label htmlFor="post-category">Category</label>
          <select
            id="post-category"
            onChange={(event) => update("category", event.target.value)}
            value={content.category}
          >
            {categories.map((category) => (
              <option key={category} value={category}>{category}</option>
            ))}
          </select>
          <label htmlFor="post-tags">Tags (comma separated)</label>
          <input
            id="post-tags"
            onChange={(event) =>
              update(
                "tags",
                event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean)
              )
            }
            value={content.tags.join(", ")}
          />
          <label htmlFor="post-cover">Cover image URL (HTTPS)</label>
          <input
            id="post-cover"
            onChange={(event) => update("cover", event.target.value)}
            type="url"
            value={content.cover}
          />
          <label htmlFor="post-cover-upload">Or upload a cover image (PNG, JPEG, WebP, GIF; max 5 MB)</label>
          <input accept="image/png,image/jpeg,image/webp,image/gif" disabled={isUploadingCover} id="post-cover-upload" onChange={(event) => uploadCover(event.target.files?.[0])} type="file" />
          {isUploadingCover && <p role="status">Uploading cover…</p>}
          <label htmlFor="post-body">Story</label>
          <textarea
            id="post-body"
            onChange={(event) => update("body", event.target.value)}
            required
            rows="14"
            value={content.body}
          />
          <div className="post-editor-actions">
            <button disabled={isSaving} type="submit">
              {isSaving ? "Saving..." : "Save draft"}
            </button>
            <button
              disabled={isSaving}
              onClick={() => setShowPreview((current) => !current)}
              type="button"
            >
              {showPreview ? "Hide preview" : "Preview"}
            </button>
            <button disabled={isSaving} onClick={publish} type="button">
              {isSaving ? "Publishing..." : "Publish"}
            </button>
          </div>
          {hasChanges && <p role="status">Unsaved changes</p>}
        </form>

        {showPreview && (
          <article className="post-preview" aria-label="Story preview">
            {content.cover && <img alt="" src={content.cover} />}
            <p className="eyebrow">{content.category}</p>
            <h2>{content.title || "Untitled story"}</h2>
            <p>{content.excerpt || content.body.slice(0, 240)}</p>
            <div className="post-body"><MarkdownBody>{content.body}</MarkdownBody></div>
            {content.tags.length > 0 && (
              <p className="post-tags">Tags: {content.tags.join(", ")}</p>
            )}
          </article>
        )}
      </div>
    </main>
  );
}

export default PostEditor;
