import React, { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import useFetch from "./useFetch";
import { apiFetch, blogsUrl } from "./api";

const BlogDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [deleteError, setDeleteError] = useState(null);
  const {
    data: blog,
    error,
    isPending,
  } = useFetch(blogsUrl(id));

  const handleClick = async () => {
    setDeleteError(null);
    try {
      const response = await apiFetch(blogsUrl(blog.id), {
        method: "DELETE",
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Could not delete the blog.");
      }

      navigate("/blogs");
    } catch (requestError) {
      setDeleteError(requestError.message);
    }
  };
  return (
    <div className="blog-details">
      {isPending && <div>Loading...</div>}
      {error && <div>{error}</div>}
      {deleteError && <div role="alert">{deleteError}</div>}
      {blog && (
        <article>
          <h2>{blog.title}</h2>
          <p>Written by {blog.author}</p>
          <div>{blog.body}</div>
          <button onClick={handleClick}>Delete</button>
          <button
            onClick={() => navigate(`/update/${blog.id}`)}
            style={{ margin: "2px" }}
          >
            Edit
          </button>
        </article>
      )}
    </div>
  );
};

export default BlogDetails;
