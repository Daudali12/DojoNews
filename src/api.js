export const API_BASE_URL = (
  process.env.REACT_APP_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

export const blogsUrl = (id) =>
  `${API_BASE_URL}/blogs${id === undefined ? "" : `/${encodeURIComponent(id)}`}`;
