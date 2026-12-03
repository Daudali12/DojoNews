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

  return fetch(url, options);
};

export const blogsUrl = (id) =>
  `${API_BASE_URL}/blogs${id === undefined ? "" : `/${encodeURIComponent(id)}`}`;
