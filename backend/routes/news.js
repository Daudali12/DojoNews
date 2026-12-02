const express = require("express");

const providerUrl = "https://newsdata.io/api/1/latest";
const cacheDurationMs = 15 * 60 * 1000;
const sections = {
  top: { category: "world" },
  ai: { category: "technology", q: '"artificial intelligence" OR AI' },
  markets: { category: "business", q: "markets OR economy" },
  pakistan: { country: "pk" },
};

function createNewsRouter({ apiKey, fetchImpl = global.fetch } = {}) {
  const router = express.Router();
  const cache = new Map();

  router.get("/", async (req, res) => {
    if (!apiKey) {
      return res.status(503).json({
        error: "News API key is missing. Add NEWSDATA_API_KEY to backend/.env.",
      });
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

    const url = new URL(providerUrl);
    url.searchParams.set("apikey", apiKey);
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
      console.error("News provider returned an unsuccessful response.");
      return res.status(502).json({
        error: "News provider could not return articles for this request.",
      });
    }

    const articles = payload.results
      .filter(
        (article) =>
          typeof article.title === "string" &&
          typeof article.link === "string" &&
          /^https?:\/\//i.test(article.link)
      )
      .map((article) => ({
        id: article.article_id || article.link,
        title: article.title,
        description: article.description || "",
        imageUrl: article.image_url || null,
        source: article.source_name || article.source_id || "News source",
        publishedAt: article.pubDate || null,
        language: article.language || null,
        link: article.link,
      }));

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
