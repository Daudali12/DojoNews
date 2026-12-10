const configuredApiUrl =
  process.env.REACT_APP_API_URL && process.env.REACT_APP_API_URL.trim();

export const API_BASE_URL = (
  configuredApiUrl ||
  (process.env.NODE_ENV !== "production"
    ? "http://localhost:8000"
    : "https://dojoblog-api-production.up.railway.app")
).replace(/\/+$/, "");

export const API_CONFIGURATION_ERROR =
  "Backend API URL is not configured. Set REACT_APP_API_URL to the deployed API URL and redeploy the frontend.";

export const apiFetch = (url, options) => {
  if (!API_BASE_URL) {
    return Promise.reject(new Error(API_CONFIGURATION_ERROR));
  }

  return fetch(url, {
    ...options,
    credentials: options?.credentials || "include",
  });
};

export const authUrl = (path = "") => `${API_BASE_URL}/api/auth${path}`;

export const postsUrl = (path = "") => `${API_BASE_URL}/api/posts${path}`;

export const dashboardPostsUrl = (path = "") =>
  `${API_BASE_URL}/api/dashboard/posts${path}`;

export const dashboardUploadsUrl = (path = "") =>
  `${API_BASE_URL}/api/dashboard/uploads${path}`;

export const adminUrl = (path = "", nonAdmin=false) => nonAdmin ? `${API_BASE_URL}${path}` : `${API_BASE_URL}/api/admin${path}`;

export const blogsUrl = (id) =>
  postsUrl(id === undefined ? "" : `/${encodeURIComponent(id)}`);
