const Parser = require("rss-parser");
const {
  canonicalizeUrl,
  classifyCategory,
  hasReliableTimestamp,
  isFreshPublication,
  stripHtml,
} = require("../normalization");
const { safeFetchText } = require("../safe-fetch");

const parser = new Parser({
  customFields: {
    item: [
      ["content:encoded", "contentEncoded"],
      ["atom:published", "rawPublished"],
      ["atom:updated", "rawUpdated"],
      ["dc:date", "rawDcDate"],
      ["published", "rawPublished"],
      ["updated", "rawUpdated"],
    ],
  },
});

async function fetchRssItems(source, { safeFetch = safeFetchText, now = new Date() } = {}) {
  const { body } = await safeFetch(source.feedUrl, { maxBytes: 2 * 1024 * 1024 });
  const feed = await parser.parseString(body);
  const publisher =
    stripHtml(feed.title) || new URL(source.feedUrl).hostname.replace(/^www\./, "");
  const items = [];

  for (const item of feed.items || []) {
    const headline = stripHtml(item.title).slice(0, 500);
    const sourceUrl = String(item.link || item.guid || "").trim();
    const publishedAt =
      item.pubDate ||
      item.rawPublished ||
      item.published ||
      item.rawUpdated ||
      item.updated ||
      item.rawDcDate ||
      item.date;
    if (
      !headline ||
      !sourceUrl ||
      sourceUrl.length > 2048 ||
      !hasReliableTimestamp(publishedAt) ||
      !isFreshPublication(publishedAt, now)
    ) {
      continue;
    }

    let canonicalUrl;
    try {
      canonicalUrl = canonicalizeUrl(sourceUrl);
    } catch {
      continue;
    }

    const summary =
      source.permittedContentScope === "headline"
        ? ""
        : stripHtml(item.contentSnippet || item.contentEncoded || item.content || item.summary || "");
    const category =
      classifyCategory(`${headline} ${summary}`, source.categories) ||
      (source.categories.length === 1 ? source.categories[0] : null);
    if (!category) {
      continue;
    }

    items.push({
      providerId: String(item.guid || item.id || "").slice(0, 500),
      canonicalUrl,
      sourceUrl,
      headline,
      publisher: publisher.slice(0, 200),
      publishedAt: new Date(publishedAt),
      excerpt: summary,
      category,
    });
    if (items.length >= source.maxItemsPerPoll) {
      break;
    }
  }

  return items;
}

module.exports = { fetchRssItems };
