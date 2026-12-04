const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { fetchRssItems } = require("../ingestion/adapters/rss");
const { validateDraft } = require("../automation/validator");

async function run() {
  const fixturePath = path.join(__dirname, "..", "fixtures", "synthetic-rss.xml");
  const now = new Date();
  const pubDate = new Date(now.getTime() - 23 * 60 * 60 * 1000).toUTCString();
  const xml = fs
    .readFileSync(fixturePath, "utf8")
    .replaceAll("FIXTURE_PUBDATE", pubDate);
  const source = {
    _id: "fixture-source",
    feedUrl: "https://fixture.example/feed.xml",
    categories: ["politics", "ai", "markets", "cybersecurity"],
    permittedContentScope: "summary",
    maxItemsPerPoll: 100,
  };
  const items = await fetchRssItems(source, {
    now,
    safeFetch: async () => ({ body: xml }),
  });
  assert.equal(items.length, 3);

  for (const item of items) {
    assert.ok(item.publishedAt);
    const story = {
      normalizedTopic: item.headline,
      category: item.category,
    };
    const draft = {
      title: item.headline,
      excerpt: item.excerpt,
      body: `# ${item.headline}\n\n${item.excerpt}`,
      category: item.category,
      tags: [item.category],
      sourceItemIds: ["fixture-news-1"],
    };
    assert.equal(
      validateDraft(draft, story, [{
        _id: { toString: () => "fixture-news-1" },
        headline: item.headline,
        excerpt: item.excerpt,
        publishedAt: item.publishedAt,
      }], now),
      null
    );
  }

  console.log("Step 4 fixture acceptance passed: 3 fresh stories, 3 valid drafts.");
}

run().catch((error) => {
  console.error(`Step 4 fixture acceptance failed: ${error.message}`);
  process.exitCode = 1;
});
