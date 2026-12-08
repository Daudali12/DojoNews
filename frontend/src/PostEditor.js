import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import ArticleView from "./ArticleView";
import { apiFetch, dashboardPostsUrl, dashboardUploadsUrl } from "./api";
import { useAuth } from "./AuthContext";

const blankPost = {
  title: "",
  excerpt: "",
  body: "",
  category: "politics",
  tags: [],
  cover: "",
};

const categories = [
  { id: "politics", label: "Politics" },
  { id: "ai", label: "AI" },
  { id: "cybersecurity", label: "Cybersecurity" },
  { id: "markets", label: "Markets" },
];

function parseTags(value) {
  return String(value || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function PostEditor() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, csrfToken } = useAuth();
  const [post, setPost] = useState(null);
  const [content, setContent] = useState(blankPost);
  const [savedContent, setSavedContent] = useState(blankPost);
  const [tagsInput, setTagsInput] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(location.state?.notice || "");
  const [fieldErrors, setFieldErrors] = useState({});
  const [isLoading, setIsLoading] = useState(Boolean(id));
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const isArchived = post?.status === "archived";
  const currentPayload = useMemo(
    () => ({ ...content, tags: parseTags(tagsInput) }),
    [content, tagsInput]
  );
  const hasChanges = useMemo(
    () => JSON.stringify(currentPayload) !== JSON.stringify(savedContent),
    [currentPayload, savedContent]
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
          const nextTags = Array.isArray(result.tags) ? result.tags : [];
          const nextContent = {
            title: result.title || "",
            excerpt: result.excerpt || "",
            body: result.body || "",
            category: result.category || "politics",
            tags: nextTags,
            cover: result.cover || "",
          };
          setPost(result);
          setContent(nextContent);
          setSavedContent(nextContent);
          setTagsInput(nextTags.join(", "));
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

  useEffect(() => {
    if (!hasChanges) return undefined;

    const confirmInternalNavigation = (event) => {
      const anchor = event.target instanceof Element
        ? event.target.closest("a[href]")
        : null;
      if (
        !anchor ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = new URL(anchor.href, window.location.href);
      if (target.origin !== window.location.origin || target.href === window.location.href) return;
      if (!window.confirm("You have unsaved changes. Leave this page and discard them?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    document.addEventListener("click", confirmInternalNavigation, true);
    return () => document.removeEventListener("click", confirmInternalNavigation, true);
  }, [hasChanges]);

  const update = (field, value) => {
    setContent((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: "" }));
    setNotice("");
  };

  const handleTagsChange = (value) => {
    setTagsInput(value);
    setContent((current) => ({ ...current, tags: parseTags(value) }));
    setFieldErrors((current) => ({ ...current, tags: "" }));
    setNotice("");
  };

  const validateContent = (requirePublishFields = false) => {
    const payload = currentPayload;
    const errors = {};
    if (requirePublishFields && !payload.title.trim()) errors.title = "Add a title before publishing.";
    if (requirePublishFields && !payload.body.trim()) errors.body = "Add story text before publishing.";
    if (payload.title.length > 180) errors.title = "Keep the title to 180 characters or fewer.";
    if (payload.excerpt.length > 400) errors.excerpt = "Keep the excerpt to 400 characters or fewer.";
    if (payload.body.length > 50000) errors.body = "Keep the story to 50,000 characters or fewer.";
    if (payload.cover.length > 2048) errors.cover = "Keep the image URL to 2,048 characters or fewer.";
    if (!categories.some((cat) => cat.id === payload.category)) {
      errors.category = "Choose one of the listed categories.";
    }
    if (payload.tags.length > 10) errors.tags = "Use no more than 10 tags.";
    if (payload.cover) {
      try {
        if (new URL(payload.cover).protocol !== "https:") throw new Error();
      } catch {
        errors.cover = "Enter a valid HTTPS image URL.";
      }
    }
    setFieldErrors(errors);
    setError("");
    setNotice("");
    const firstInvalid = Object.keys(errors)[0];
    if (firstInvalid) document.getElementById(`post-${firstInvalid}`)?.focus();
    return Object.keys(errors).length === 0;
  };

  const request = async (path, options) => {
    const response = await apiFetch(path, options);
    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Could not save this story.");
    }
    return result;
  };

  const syncSavedResult = (result) => {
    const nextTags = Array.isArray(result.tags) ? result.tags : [];
    const nextContent = {
      title: result.title || "",
      excerpt: result.excerpt || "",
      body: result.body || "",
      category: result.category || "politics",
      tags: nextTags,
      cover: result.cover || "",
    };
    setPost(result);
    setContent(nextContent);
    setSavedContent(nextContent);
    setTagsInput(nextTags.join(", "));
  };

  const saveDraft = async () => {
    if (isArchived || !validateContent()) return null;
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
          body: JSON.stringify(currentPayload),
        }
      );
      syncSavedResult(result);
      setNotice(
        post?.status === "published"
          ? "Revision saved privately. The live story is unchanged until you publish this revision."
          : "Draft saved."
      );
      if (!id) {
        navigate(`/dashboard/posts/${encodeURIComponent(result.id)}/edit`, {
          replace: true,
          state: { notice: "Draft saved." },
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
    if (isArchived || !validateContent(true)) return;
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
            body: JSON.stringify(currentPayload),
          }
        );
        syncSavedResult(savedPost);
        setNotice(
          post?.status === "published"
            ? "Revision saved privately; publishing is still in progress. The live story is unchanged until publication succeeds."
            : "Draft saved; publishing is still in progress."
        );
      }

      const publishedPost = await request(
        dashboardPostsUrl(`/${encodeURIComponent(savedPost.id)}/publish`),
        {
          method: "POST",
          headers: { "X-CSRF-Token": csrfToken },
        }
      );
      navigate("/dashboard/posts", {
        state: {
          notice: `“${publishedPost.title}” was published.`,
          publishedPost: {
            title: publishedPost.title,
            url: `/blogs/${encodeURIComponent(publishedPost.slug)}`,
          },
        },
      });
    } catch (requestError) {
      const missingField = {
        "Add a title before publishing.": "title",
        "Add story text before publishing.": "body",
      }[requestError.message];
      if (missingField) {
        setError("");
        setFieldErrors({ [missingField]: requestError.message });
        document.getElementById(`post-${missingField}`)?.focus();
      } else {
        setError(requestError.message);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const uploadCover = async (file) => {
    if (!file || isArchived) return;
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
    return (
      <main className="post-editor">
        <p className="status-banner" role="status">Loading your story...</p>
      </main>
    );
  }

  return (
    <main className="post-editor">
      <header className="post-editor-header">
        <div>
          <p className="eyebrow">WRITER WORKSPACE</p>
          <h1>{post ? "Edit your story" : "Write a story"}</h1>
          <div className="editor-status-row">
            {post && (
              <span className={`post-status post-status-${post.status}`}>
                {post.status}
              </span>
            )}
            <span className={`save-state-pill${hasChanges ? " is-dirty" : " is-saved"}`} role="status">
              {isSaving ? "Saving..." : hasChanges ? "Unsaved changes" : post ? "All changes saved" : "New draft"}
            </span>
          </div>
        </div>
        <div className="editor-header-links">
          {post?.status === "published" && post.slug && (
            <Link className="secondary-link" to={`/blogs/${encodeURIComponent(post.slug)}`}>
              View live article &rarr;
            </Link>
          )}
          <Link to="/dashboard/posts">Back to your stories</Link>
        </div>
      </header>

      {isArchived && (
        <div className="form-error archived-banner" role="alert">
          This post was archived by an administrator. Only an administrator can restore it to draft before it can be edited or published again.
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <div className={`editor-preview-layout${showPreview ? " has-preview" : ""}`}>
        <form
          className="post-editor-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            saveDraft();
          }}
        >
          <label htmlFor="post-title">Title</label>
          <input
            aria-describedby={fieldErrors.title ? "post-title-error" : undefined}
            aria-invalid={Boolean(fieldErrors.title)}
            disabled={isArchived}
            id="post-title"
            maxLength="180"
            onChange={(event) => update("title", event.target.value)}
            placeholder="Write a clear, specific headline"
            value={content.title}
          />
          {fieldErrors.title && <p className="field-error" id="post-title-error">{fieldErrors.title}</p>}

          <label htmlFor="post-excerpt">Excerpt</label>
          <textarea
            aria-describedby={fieldErrors.excerpt ? "post-excerpt-error" : undefined}
            aria-invalid={Boolean(fieldErrors.excerpt)}
            disabled={isArchived}
            id="post-excerpt"
            maxLength="400"
            onChange={(event) => update("excerpt", event.target.value)}
            placeholder="Summarize the key takeaway in 1–2 sentences"
            rows="3"
            value={content.excerpt}
          />
          {fieldErrors.excerpt && <p className="field-error" id="post-excerpt-error">{fieldErrors.excerpt}</p>}

          <div className="editor-meta-grid">
            <div>
              <label htmlFor="post-category">Category</label>
              <select
                aria-describedby={fieldErrors.category ? "post-category-error" : undefined}
                aria-invalid={Boolean(fieldErrors.category)}
                disabled={isArchived}
                id="post-category"
                onChange={(event) => update("category", event.target.value)}
                value={content.category}
              >
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.label}</option>
                ))}
              </select>
              {fieldErrors.category && <p className="field-error" id="post-category-error">{fieldErrors.category}</p>}
            </div>

            <div>
              <label htmlFor="post-tags">Tags (comma separated)</label>
              <input
                aria-describedby={fieldErrors.tags ? "post-tags-error" : undefined}
                aria-invalid={Boolean(fieldErrors.tags)}
                disabled={isArchived}
                id="post-tags"
                onChange={(event) => handleTagsChange(event.target.value)}
                placeholder="e.g. policy, semiconductors, briefing"
                value={tagsInput}
              />
              {fieldErrors.tags && <p className="field-error" id="post-tags-error">{fieldErrors.tags}</p>}
            </div>
          </div>

          <label htmlFor="post-cover">Cover image URL (HTTPS)</label>
          <input
            aria-describedby={fieldErrors.cover ? "post-cover-error" : undefined}
            aria-invalid={Boolean(fieldErrors.cover)}
            disabled={isArchived}
            id="post-cover"
            onChange={(event) => update("cover", event.target.value)}
            placeholder="https://images.example.com/cover.jpg"
            type="url"
            value={content.cover}
          />
          {fieldErrors.cover && <p className="field-error" id="post-cover-error">{fieldErrors.cover}</p>}

          <label htmlFor="post-cover-upload">Or upload a cover image (PNG, JPEG, WebP, GIF; max 5 MB)</label>
          <input
            accept="image/png,image/jpeg,image/webp,image/gif"
            disabled={isUploadingCover || isArchived}
            id="post-cover-upload"
            onChange={(event) => uploadCover(event.target.files?.[0])}
            type="file"
          />
          {isUploadingCover && <p role="status">Uploading cover…</p>}

          <label htmlFor="post-body">Story (required to publish)</label>
          <textarea
            aria-describedby={fieldErrors.body ? "post-body-error" : undefined}
            aria-invalid={Boolean(fieldErrors.body)}
            disabled={isArchived}
            id="post-body"
            onChange={(event) => update("body", event.target.value)}
            placeholder="Write in Markdown: ## Subheading, **bold**, *italic*, - bullet lists, > quotes"
            rows="14"
            value={content.body}
          />
          {fieldErrors.body && <p className="field-error" id="post-body-error">{fieldErrors.body}</p>}

          <div className="post-editor-actions">
            <button disabled={isSaving || isArchived} type="submit">
              {isSaving ? "Saving..." : post?.status === "published" ? "Save private revision" : "Save draft"}
            </button>
            <button
              disabled={isSaving}
              onClick={() => setShowPreview((current) => !current)}
              type="button"
            >
              {showPreview ? "Hide preview" : "Preview"}
            </button>
            <button className="publish-btn" disabled={isSaving || isArchived} onClick={publish} type="button">
              {isSaving ? "Publishing..." : "Publish"}
            </button>
          </div>
        </form>

        {showPreview && (
          <section className="post-preview blog-details" aria-label="Story preview">
            <p className="eyebrow preview-banner">LIVE RENDERING PREVIEW</p>
            <ArticleView
              article={{
                ...currentPayload,
                author: user?.email || post?.author || "Writer",
                publishedAt: post?.publishedAt || null,
              }}
              isPreview
            />
          </section>
        )}
      </div>
    </main>
  );
}

export default PostEditor;
