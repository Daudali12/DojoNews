import { API_BASE_URL, apiFetch } from "../api";

export const agentUrl = (path = "") => `${API_BASE_URL}/api/agent${path}`;

async function readResponse(response) {
  const text = await response.text();
  let result = {};
  if (text) {
    try {
      result = JSON.parse(text);
    } catch {
      throw new Error("The agent API returned an unreadable response.");
    }
  }
  if (!response.ok) {
    throw new Error(result.error || "The newsroom request could not be completed.");
  }
  return result;
}

export { readResponse };

export async function agentRequest(path, { csrfToken, ...options } = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (csrfToken) headers.set("X-CSRF-Token", csrfToken);
  const response = await apiFetch(agentUrl(path), { ...options, headers });
  return readResponse(response);
}
