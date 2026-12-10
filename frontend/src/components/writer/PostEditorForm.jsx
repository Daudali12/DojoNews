import React from "react";

const categories = [
  { id: "politics", label: "Politics" },
  { id: "ai", label: "AI" },
  { id: "cybersecurity", label: "Cybersecurity" },
  { id: "markets", label: "Markets" },
];

function PostEditorForm({
  content,
  tagsInput,
  fieldErrors,
  isArchived,
  isSaving,
  isUploadingCover,
  showPreview,
  post,
  onUpdate,
  onTagsChange,
  onUploadCover,
  onTogglePreview,
  onSaveDraft,
  onPublish,
}) {
  return (
    <form
      className="post-editor-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSaveDraft();
      }}
    >
      <label htmlFor="post-title">Title</label>
      <input
        aria-describedby={fieldErrors.title ? "post-title-error" : undefined}
        aria-invalid={Boolean(fieldErrors.title)}
        disabled={isArchived}
        id="post-title"
        maxLength="180"
        onChange={(event) => onUpdate("title", event.target.value)}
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
        onChange={(event) => onUpdate("excerpt", event.target.value)}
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
            onChange={(event) => onUpdate("category", event.target.value)}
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
            onChange={(event) => onTagsChange(event.target.value)}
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
        onChange={(event) => onUpdate("cover", event.target.value)}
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
        onChange={(event) => onUploadCover(event.target.files?.[0])}
        type="file"
      />
      {isUploadingCover && <p role="status">Uploading cover…</p>}

      <label htmlFor="post-body">Story (required to publish)</label>
      <textarea
        aria-describedby={fieldErrors.body ? "post-body-error" : undefined}
        aria-invalid={Boolean(fieldErrors.body)}
        disabled={isArchived}
        id="post-body"
        onChange={(event) => onUpdate("body", event.target.value)}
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
          onClick={onTogglePreview}
          type="button"
        >
          {showPreview ? "Hide preview" : "Preview"}
        </button>
        <button className="publish-btn" disabled={isSaving || isArchived} onClick={onPublish} type="button">
          {isSaving ? "Publishing..." : "Publish"}
        </button>
      </div>
    </form>
  );
}

export default PostEditorForm;
