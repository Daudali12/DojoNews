const { getGeminiKeysHealth } = require("../agent/gemini-client");

/**
 * GET /api/admin/gemini-keys-health
 * Get health status of all configured Gemini API keys
 */
async function getGeminiKeysHealthHandler(req, res) {
  const health = getGeminiKeysHealth();
  const healthyCount = health.filter((k) => k.isHealthy).length;
  return res.json({
    totalKeys: health.length,
    healthyKeys: healthyCount,
    keys: health,
  });
}

module.exports = {
  getGeminiKeysHealthHandler,
};