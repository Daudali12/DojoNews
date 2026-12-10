import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import useFetch from "./useFetch";
import { apiFetch, blogsUrl } from "./api";

const UpdateBlog = () => {
  const { id } = useParams();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [author, setAuthor] = useState("mario");
  const [updateError, setUpdateError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const navigate = useNavigate();

  const {
    data: blog,
    error,
    isPending,
  } = useFetch(blogsUrl(id));

  useEffect(() => {
    if (blog) {
      setTitle(blog.title);
      setBody(blog.body);
      setAuthor(blog.author);
    }
  }, [blog]);

  const handleUpdate = async (e) => {
    e.preventDefault();
    const updatedBlog = { title, body, author };
    setIsSaving(true);
    setUpdateError(null);

    try {
      const response = await apiFetch(blogsUrl(id), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updatedBlog),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Could not update the blog.");
      }

      navigate("/blogs");
    } catch (requestError) {
      setUpdateError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  };
  return (
    <div className="create">
      <h2>Update Blog</h2>
      {isPending && <div>Loading...</div>}
      {error && <div>{error}</div>}
      {updateError && <div role="alert">{updateError}</div>}
      {blog && (
        <form onSubmit={handleUpdate}>
          <label>Blog Title:</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <label>Blog Body:</label>
          <textarea
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
          ></textarea>
          <label>Blog Author:</label>
          <select
            required
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
          >
            <option value="mario">mario</option>
            <option value="yoshi">yoshi</option>
          </select>
          <button disabled={isSaving}>
            {isSaving ? "Updating Blog..." : "Update Blog"}
          </button>
        </form>
      )}
    </div>
  );
};

export default UpdateBlog;
