import React from "react";
import ArticleView from "../blog/ArticleView";

function PostEditorPreview({ content, user, post }) {
  return (
    <section className="post-preview blog-details" aria-label="Story preview">
      <p className="eyebrow preview-banner">LIVE RENDERING PREVIEW</p>
      <ArticleView
        article={{
          ...content,
          author: user?.email || post?.author || "Writer",
          publishedAt: post?.publishedAt || null,
        }}
        isPreview
      />
    </section>
  );
}

export default PostEditorPreview;
