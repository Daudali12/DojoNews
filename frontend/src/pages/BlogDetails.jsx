import React from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import ArticleView from "../components/blog/ArticleView";
import useFetch from "../useFetch";
import { postsUrl } from "../api";

const BlogDetails = () => {
  const { slug } = useParams();
  const location = useLocation();
  const { data: blog, error, isPending } = useFetch(
    postsUrl(`/${encodeURIComponent(slug)}`)
  );
  const requestedBackTo = new URLSearchParams(location.search).get("backTo");
  const backTo =
    location.state?.backTo ||
    (requestedBackTo?.startsWith("/blogs?") ||
    requestedBackTo === "/blogs" ||
    requestedBackTo?.startsWith("/?") ||
    requestedBackTo === "/"
      ? requestedBackTo
      : "/blogs");

  return (
    <main className="blog-details">
      <Link className="back-link" to={backTo}>&larr; Back to stories</Link>
      {isPending && <p className="status-banner" role="status">Loading story...</p>}
      {error && <p className="form-error" role="alert">Could not load this story: {error}</p>}
      {blog && <ArticleView article={blog} />}
    </main>
  );
};

export default BlogDetails;
