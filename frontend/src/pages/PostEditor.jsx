import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import PostEditorForm from "../components/writer/PostEditorForm";
import PostEditorPreview from "../components/writer/PostEditorPreview";
import { apiFetch, dashboardPostsUrl, dashboardUploadsUrl } from "../api";
import { useAuth } from "../context/AuthContext";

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
        <PostEditorForm
          content={content}
          tagsInput={tagsInput}
          fieldErrors={fieldErrors}
          isArchived={isArchived}
          isSaving={isSaving}
          isUploadingCover={isUploadingCover}
          showPreview={showPreview}
          post={post}
          onUpdate={update}
          onTagsChange={handleTagsChange}
          onUploadCover={uploadCover}
          onTogglePreview={() => setShowPreview((current) => !current)}
          onSaveDraft={saveDraft}
          onPublish={publish}
        />

        {showPreview && (
          <PostEditorPreview
            content={currentPayload}
            user={user}
            post={post}
          />
        )}
      </div>
    </main>
  );
}

export default PostEditor;
