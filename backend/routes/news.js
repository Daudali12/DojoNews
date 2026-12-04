const express = require("express");

const defaultProviderUrl = "https://newsdata.io/api/2/news";
const cacheDurationMs = 15 * 60 * 1000;
const sections = {
  top: { category: "world" },
  ai: { category: "technology", q: '"artificial intelligence" OR AI' },
  markets: { category: "business", q: "markets OR economy" },
  pakistan: { country: "pk" },
};

function normalizeNewsUrl(value) {
  if (typeof value !== "string") {
    return null;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }

    if (url.hostname === "newsonair.gov.in") {
      url.hostname = "www.newsonair.gov.in";
    }

    return url.toString();
  } catch {
    return null;
  }
}

function normalizeNewsLink(value) {
  const normalizedUrl = normalizeNewsUrl(value);
  if (!normalizedUrl) {
    return null;
  }

  const url = new URL(normalizedUrl);
  if (url.hostname === "menafn.com") {
    url.hostname = "www.menafn.com";
  }

  return url.toString();
}

function createNewsRouter({
  apiKey,
  providerUrl = defaultProviderUrl,
  fetchImpl = global.fetch,
} = {}) {
  const router = express.Router();
  const cache = new Map();

  let configuredUrl;
  try {
    configuredUrl = new URL(providerUrl || defaultProviderUrl);
  } catch {
    configuredUrl = null;
  }
  const configuredKey =
    apiKey || configuredUrl?.searchParams.get("apikey") || "";

  router.get("/", async (req, res) => {
    if (!configuredKey) {
      return res.status(503).json({
        error: "News API key is missing. Add NEWSDATA_API_KEY to the backend service variables.",
      });
    }
    if (
      !configuredUrl ||
      configuredUrl.protocol !== "https:" ||
      !["newsdata.io", "www.newsdata.io"].includes(configuredUrl.hostname)
    ) {
      return res.status(503).json({ error: "News API URL is invalid. Use the HTTPS NewsData.io endpoint." });
    }

    const section = req.query.section;
    if (typeof section !== "string" || !sections[section]) {
      return res.status(400).json({
        error: "Choose one of these news sections: top, ai, markets, or pakistan.",
      });
    }

    const language = req.query.language || "en,ur";
    if (!["en", "ur", "en,ur", "ur,en"].includes(language)) {
      return res.status(400).json({
        error: "Language must be en, ur, or en,ur.",
      });
    }

    const normalizedLanguage = language === "ur,en" ? "en,ur" : language;
    const cacheKey = `${section}:${normalizedLanguage}`;
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json(cached.data);
    }

    const url = new URL(configuredUrl);
    url.searchParams.set("apikey", configuredKey);
    url.searchParams.set("language", normalizedLanguage);
    for (const [key, value] of Object.entries(sections[section])) {
      url.searchParams.set(key, value);
    }

    let response;
    try {
      response = await fetchImpl(url, {
        signal: AbortSignal.timeout(10000),
      });
    } catch (error) {
      console.error("News provider request failed:", error.name);
      return res.status(502).json({
        error: "Could not reach the news provider. Try again later.",
      });
    }

    if (!response.ok) {
      console.error("News provider returned HTTP status:", response.status);
      return res.status(502).json({
        error:
          response.status === 429
            ? "Free news API quota reached. Please try again later."
            : "News provider rejected the request. Check the API key and filters.",
      });
    }

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      console.error("News provider returned invalid JSON:", error.name);
      return res.status(502).json({
        error: "News provider returned an invalid response.",
      });
    }

    if (payload.status !== "success" || !Array.isArray(payload.results)) {
      console.error(
        "News provider returned an unsuccessful response:",
        payload.code || payload.status || "unknown",
        payload.message || payload.results?.message || ""
      );
      return res.status(502).json({
        error: "News provider could not return articles. Check the API key, plan limits, and Railway logs.",
      });
    }

    const articles = payload.results
      .map((article) => {
        const link = normalizeNewsLink(article.url || article.link);
        if (typeof article.title !== "string" || !link) {
          return null;
        }

        return {
          id: article.id || article.article_id || link,
          title: article.title,
          description: article.meta_description || article.description || article.ai?.summary || "",
          imageUrl: normalizeNewsUrl(article.media?.image_url || article.image_url),
          source: article.source?.name || article.source_name || article.source_id || "News source",
          publishedAt: article.published_at || article.pubDate || null,
          language: article.language || null,
          link,
        };
      })
      .filter(Boolean);

    const data = {
      section,
      articles,
      fetchedAt: new Date().toISOString(),
    };
    cache.set(cacheKey, {
      data,
      expiresAt: Date.now() + cacheDurationMs,
    });

    res.json(data);
  });

  return router;
}

module.exports = createNewsRouter;
