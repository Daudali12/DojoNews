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
  assert.equal(items.length, 4);

  for (const item of items) {
    assert.ok(item.publishedAt);
    const story = {
      normalizedTopic: item.headline,
      category: item.category,
    };
    const bodies = {
      politics: {
        title: "Lawmakers advance revised election rules",
        excerpt: "A final vote approved campaign rule changes that take effect next year.",
        body: `DojoNews Synthetic Feed reported legislators backed election measures during a final chamber vote, with revised campaign rules taking effect next year.\n\nAccording to DojoNews Synthetic Feed, parliamentary committees will publish guidance for regional offices next month.`,
      },
      ai: {
        title: "Organization adds safeguards to AI review",
        excerpt: "Engineers plan pre-release oversight and monthly evaluations.",
        body: "DojoNews Synthetic Feed reported the organization introduced additional oversight for automated systems before any release. Engineers plan monthly evaluations and will share results from machine learning tools used in customer service.",
      },
      markets: {
        title: "Investors review inflation and rate outlook",
        excerpt: "Consumer price growth slowed while officials maintained their rate outlook.",
        body: "DojoNews Synthetic Feed reported investors reviewed inflation figures and benchmark rates on Monday as consumer prices slowed. Officials said borrowing costs would remain unchanged through June while market trading volume increased.",
      },
      cybersecurity: {
        title: "Security vendor patches account flaw",
        excerpt: "A patch addresses a software flaw affecting customer accounts.",
        body: "DojoNews Synthetic Feed reported a software flaw exposed customer accounts on affected deployments. The vendor released a patch for affected versions, and administrators can update those installations.\n\nAccording to DojoNews Synthetic Feed, the advisory describes affected products and remediation steps.",
      },
    };
    const draft = {
      ...bodies[item.category],
      category: item.category,
      tags: [item.category],
      sourceItemIds: ["fixture-news-1"],
    };
    assert.ok(draft.title, `No draft fixture configured for ${item.category}`);
    assert.equal(
      validateDraft(draft, story, [{
        _id: { toString: () => "fixture-news-1" },
        headline: item.headline,
        excerpt: item.excerpt,
        publisher: item.publisher,
        publishedAt: item.publishedAt,
      }], now),
      null
    );
  }

  console.log("Step 4 fixture acceptance passed: 4 fresh stories, 4 valid drafts.");
}

run().catch((error) => {
  console.error(`Step 4 fixture acceptance failed: ${error.message}`);
  process.exitCode = 1;
});
