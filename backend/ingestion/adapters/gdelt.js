const {
  canonicalizeUrl,
  hasReliableTimestamp,
  isFreshPublication,
  stripHtml,
} = require("../normalization");
const { safeFetchText } = require("../safe-fetch");

const categoryQueries = {
  politics: '("politics" OR election OR parliament OR government OR president)',
  ai: '("artificial intelligence" OR AI OR "machine learning" OR semiconductor)',
  cybersecurity: '(cybersecurity OR ransomware OR malware OR "data breach")',
  markets: '(stock market OR economy OR inflation OR finance OR business)',
};

function readAttribute(tag, names) {
  for (const name of names) {
    const expression = new RegExp(
      `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
      "i"
    );
    const match = tag.match(expression);
    if (match) {
      return match[1] || match[2] || match[3] || "";
    }
  }
  return "";
}

function parseJsonLd(html) {
  const scripts = html.matchAll(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  const results = [];

  for (const match of scripts) {
    try {
      const parsed = JSON.parse(match[1]);
      const objects = Array.isArray(parsed) ? parsed : [parsed];
      for (const object of objects) {
        const graph = Array.isArray(object["@graph"]) ? object["@graph"] : [object];
        results.push(...graph);
      }
    } catch {
      continue;
    }
  }
  return results;
}

function extractArticleMetadata(html, sourceUrl) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  const metadata = new Map();
  for (const tag of tags) {
    const key = (
      readAttribute(tag, ["property", "name", "itemprop"]) || ""
    ).toLowerCase();
    const value = readAttribute(tag, ["content"]);
    if (key && value && !metadata.has(key)) {
      metadata.set(key, value);
    }
  }

  const jsonLd = parseJsonLd(html);
  const structured = jsonLd.find((item) => item.datePublished);
  const timeTag = html.match(/<time\b[^>]*datetime=["']([^"']+)["'][^>]*>/i);
  const publishedAt =
    metadata.get("article:published_time") ||
    metadata.get("datepublished") ||
    structured?.datePublished ||
    (timeTag && timeTag[1]);
  const description =
    metadata.get("description") ||
    metadata.get("og:description") ||
    metadata.get("twitter:description") ||
    structured?.description ||
    "";
  const structuredBody = structured?.articleBody || "";
  const canonicalTag = (html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i) || [])[0];
  const canonicalHref = canonicalTag && readAttribute(canonicalTag, ["href"]);
  const publisher =
    metadata.get("og:site_name") ||
    structured?.publisher?.name ||
    new URL(sourceUrl).hostname.replace(/^www\./, "");

  let resolvedCanonical = sourceUrl;
  if (canonicalHref) {
    try {
      resolvedCanonical = new URL(canonicalHref, sourceUrl).toString();
    } catch {
      resolvedCanonical = sourceUrl;
    }
  }

  return {
    publishedAt: publishedAt || null,
    excerpt: stripHtml(description),
    articleBody: stripHtml(structuredBody),
    publisher: stripHtml(publisher).slice(0, 200),
    canonicalUrl: resolvedCanonical,
  };
}

async function fetchArticleLead(article, category, source, safeFetch, now) {
  if (
    typeof article.url !== "string" ||
    article.url.length > 2048 ||
    typeof article.title !== "string" ||
    !article.title.trim()
  ) {
    return null;
  }

  const { body } = await safeFetch(article.url, { maxBytes: 2 * 1024 * 1024 });
  const metadata = extractArticleMetadata(body, article.url);
  if (
    !metadata.publishedAt ||
    !hasReliableTimestamp(metadata.publishedAt) ||
    !isFreshPublication(metadata.publishedAt, now)
  ) {
    return null;
  }

  const permittedExcerpt =
    source.permittedContentScope === "headline"
      ? ""
      : source.permittedContentScope === "full-text"
        ? metadata.articleBody || metadata.excerpt
        : metadata.excerpt;
  let canonicalUrl;
  try {
    canonicalUrl = canonicalizeUrl(metadata.canonicalUrl);
  } catch {
    return null;
  }

  return {
    providerId: "",
    canonicalUrl,
    sourceUrl: article.url.slice(0, 2048),
    headline: stripHtml(article.title).slice(0, 500),
    publisher: metadata.publisher,
    publishedAt: new Date(metadata.publishedAt),
    excerpt: permittedExcerpt,
    category,
  };
}

async function fetchGdeltItems(source, { safeFetch = safeFetchText, now = new Date() } = {}) {
  const categories = source.categories.filter((category) => categoryQueries[category]);
  if (!categories.length) {
    return [];
  }

  // GDELT applies maxrecords per category query. Treat the source setting as
  // a per-category bound, so adding categories does not divide discovery capacity.
  const maxPerCategory = Math.min(250, Math.max(1, source.maxItemsPerPoll));
  const items = [];
  const warnings = [];

  for (const category of categories) {
    const apiUrl = new URL("https://api.gdeltproject.org/api/v2/doc/doc");
    apiUrl.searchParams.set("query", `${categoryQueries[category]} sourcelang:English`);
    apiUrl.searchParams.set("mode", "ArtList");
    apiUrl.searchParams.set("format", "json");
    apiUrl.searchParams.set("maxrecords", String(Math.min(250, maxPerCategory)));
    apiUrl.searchParams.set("timespan", "24h");
    apiUrl.searchParams.set("sort", "DateDesc");

    let articles;
    try {
      const { body } = await safeFetch(apiUrl.toString(), { maxBytes: 2 * 1024 * 1024 });
      articles = JSON.parse(body).articles || [];
    } catch (error) {
      warnings.push(`${category} discovery failed: ${error.message}`);
      continue;
    }

    let categoryItems = 0;
    for (const article of articles) {
      let result;
      try {
        result = await fetchArticleLead(article, category, source, safeFetch, now);
      } catch (error) {
        warnings.push(`${category} article fetch failed: ${error.message}`);
        continue;
      }
      if (result) {
        items.push(result);
        categoryItems += 1;
      }
      if (categoryItems >= maxPerCategory) break;
    }
  }

  return { items, warnings };
}

module.exports = {
  extractArticleMetadata,
  fetchGdeltItems,
};
