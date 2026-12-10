/**
 * Multi-key Gemini API Rotator and Quota Failover Service
 * Supports GEMINI_API_KEYS (comma-separated) and legacy GEMINI_API_KEY.
 * Handles automatic failover on 429 / RESOURCE_EXHAUSTED / quota exhaustion,
 * per-key cooldowns, round-robin load distribution, and health monitoring.
 */

const keyCooldowns = new Map(); // keyString -> timestamp until which it is on cooldown
const DEFAULT_COOLDOWN_MS = 60000; // 60 seconds cooldown on rate limit (429)
let roundRobinIndex = 0;

function maskKey(key) {
  if (!key || key.length < 8) return "***";
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

/**
 * Parses and returns active Gemini API keys from environment variables.
 * Checks GEMINI_API_KEYS first, falls back to GEMINI_API_KEY.
 */
function getGeminiApiKeys(providerConfig = {}) {
  if (providerConfig.apiKey) {
    return [providerConfig.apiKey];
  }
  const multiKeys = process.env.GEMINI_API_KEYS || "";
  const keys = multiKeys
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  if (keys.length > 0) {
    return keys;
  }

  const singleKey = process.env.GEMINI_API_KEY;
  if (singleKey) {
    return [singleKey.trim()];
  }

  return [];
}

/**
 * Returns health status of all configured Gemini keys.
 */
function getGeminiKeysHealth() {
  const keys = getGeminiApiKeys();
  const now = Date.now();
  return keys.map((key, index) => {
    const cooldownUntil = keyCooldowns.get(key) || 0;
    const isHealthy = now >= cooldownUntil;
    return {
      index: index + 1,
      masked: maskKey(key),
      isHealthy,
      cooldownRemainingMs: isHealthy ? 0 : cooldownUntil - now,
    };
  });
}

/**
 * Selects the next available healthy Gemini key using round-robin.
 * If all keys are on cooldown, falls back to the least recently used or first key with a warning.
 */
function getNextHealthyKey(providerConfig = {}) {
  const keys = getGeminiApiKeys(providerConfig);
  if (keys.length === 0) return null;

  const now = Date.now();
  // First pass: try round-robin on healthy keys
  for (let i = 0; i < keys.length; i++) {
    const idx = (roundRobinIndex + i) % keys.length;
    const key = keys[idx];
    const cooldown = keyCooldowns.get(key) || 0;
    if (now >= cooldown) {
      roundRobinIndex = (idx + 1) % keys.length;
      return { key, index: idx + 1 };
    }
  }

  // Second pass: all keys are on cooldown; pick the one with the earliest cooldown expiry
  let earliestIdx = 0;
  let earliestTime = keyCooldowns.get(keys[0]) || 0;
  for (let i = 1; i < keys.length; i++) {
    const time = keyCooldowns.get(keys[i]) || 0;
    if (time < earliestTime) {
      earliestTime = time;
      earliestIdx = i;
    }
  }
  roundRobinIndex = (earliestIdx + 1) % keys.length;
  console.warn(
    `[GeminiRotator] Warning: All ${keys.length} Gemini API keys are currently rate-limited (cooldown). Forcing key #${earliestIdx + 1} (${maskKey(keys[earliestIdx])}).`
  );
  return { key: keys[earliestIdx], index: earliestIdx + 1 };
}

/**
 * Marks a specific key as rate-limited (on cooldown).
 */
function markKeyRateLimited(key, cooldownMs = DEFAULT_COOLDOWN_MS) {
  if (!key) return;
  const cooldownUntil = Date.now() + cooldownMs;
  keyCooldowns.set(key, cooldownUntil);
  console.warn(
    `[GeminiRotator] Key ${maskKey(key)} hit rate limit (429 / quota exhausted). Placed on cooldown for ${cooldownMs / 1000}s.`
  );
}

/**
 * Executes a fetch request against Gemini API with multi-key automatic failover and rotation.
 */
async function fetchWithGeminiFailover(urlBuilder, fetchOptionsBuilder, { maxRetries } = {}, providerConfig = {}) {
  const keys = getGeminiApiKeys(providerConfig);
  if (keys.length === 0) {
    const error = new Error("GEMINI_API_KEY or GEMINI_API_KEYS is not configured.");
    error.permanent = true;
    error.status = 400;
    throw error;
  }

  const attemptsAllowed = maxRetries !== undefined ? maxRetries : Math.max(keys.length * 2, 3);
  let lastError = null;

  for (let attempt = 1; attempt <= attemptsAllowed; attempt++) {
    const healthy = getNextHealthyKey(providerConfig);
    if (!healthy) {
      throw new Error("No Gemini API keys available.");
    }
    const { key, index } = healthy;
    const url = urlBuilder(key);
    const options = fetchOptionsBuilder(key);

    try {
      const response = await fetch(url, options);
      if (response.status === 429) {
        // Rate limit / quota exceeded
        markKeyRateLimited(key, DEFAULT_COOLDOWN_MS);
        const errText = await response.text().catch(() => "");
        const error = new Error(`Gemini API key #${index} (${maskKey(key)}) hit rate limit (429): ${errText.slice(0, 200)}`);
        error.status = 429;
        error.retryable = true;
        lastError = error;
        continue; // Try next key
      }

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        const error = new Error(`Gemini API request failed (${response.status}) using key #${index}: ${errText.slice(0, 300)}`);
        error.status = response.status;
        error.retryable = [408, 429, 500, 502, 503, 504].includes(response.status);
        if ([400, 401, 403].includes(response.status)) {
          // Bad request or invalid key - mark key as temporarily bad and try others
          markKeyRateLimited(key, 30000);
          error.permanent = response.status === 400 || response.status === 403;
        }
        lastError = error;
        if (error.permanent) {
          throw error;
        }
        continue;
      }

      // Success!
      return { response, usedKeyIndex: index, maskedKey: maskKey(key) };
    } catch (networkError) {
      lastError = networkError;
      if (networkError.status && [400, 401, 403].includes(networkError.status)) {
        throw networkError;
      }
      // Network or timeout error
      console.warn(`[GeminiRotator] Error with key #${index} (${maskKey(key)}): ${networkError.message}. Rotating key...`);
    }
  }

  // If all keys failed
  const finalError = new Error(
    `All ${keys.length} Gemini API keys failed or were quota-blocked. Last error: ${lastError ? lastError.message : "Unknown error"}`
  );
  finalError.status = lastError?.status || 429;
  finalError.quotaBlocked = true;
  throw finalError;
}

module.exports = {
  getGeminiApiKeys,
  getGeminiKeysHealth,
  getNextHealthyKey,
  markKeyRateLimited,
  fetchWithGeminiFailover,
  maskKey,
};
