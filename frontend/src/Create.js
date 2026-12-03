import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch, blogsUrl } from "./api";
const Create = () => {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [author, setAuthor] = useState("mario");
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState(null);
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    const blog = { title, body, author };
    setIsPending(true);
    setError(null);

    try {
      const response = await apiFetch(blogsUrl(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(blog),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Could not add the blog.");
      }

      navigate("/blogs");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsPending(false);
    }
  };
  return (
    <div className="create">
      <h2>Add a new Blog</h2>
      {error && <div role="alert">{error}</div>}
      <form onSubmit={handleSubmit}>
        <label>Blog title:</label>
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <label>Blog body:</label>
        <textarea
          required
          value={body}
          onChange={(e) => setBody(e.target.value)}
        ></textarea>
        <label>Blog author:</label>
        <select value={author} onChange={(e) => setAuthor(e.target.value)}>
          <option value="mario">mario</option>
          <option value="yoshi">yoshi</option>
        </select>

        {!isPending && <button>Add Blog</button>}
        {isPending && <button disabled>Adding Blog...</button>}
      </form>
    </div>
  );
};

export default Create;
