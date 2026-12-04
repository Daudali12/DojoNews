const assert = require("node:assert/strict");
const { test } = require("node:test");
const { generateDraft } = require("../automation/generator");
const { validateDraft } = require("../automation/validator");
const { publishAutomatedStory } = require("../automation/publishing");

class FakeSettings {
  static async findOneAndUpdate(query, update) {
    return { enabled: FakeSettings.enabled, dailyRunTimeUtc: "09:00" };
  }
}

class FakeBlogPublicationStore {
  static records = new Map();
  static async findOne(query) {
    return Array.from(this.records.values()).find(
      (post) => String(post.storyId) === String(query.storyId)
    ) || null;
  }
  static async reset() {
    this.records.clear();
  }
}

class FakeAutomatedBlog {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = "post-1";
  }
  async save() {
    FakeBlogPublicationStore.records.set(this._id, this);
  }
  static async findOne(query) {
    return FakeBlogPublicationStore.findOne(query);
  }
}

class FakeRevision {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = "revision-1";
  }
  async save() {}
}

class FakeAudit {
  static records = [];
  static async create(event) {
    this.records.push(event);
  }
}

class FakeStoryPublicationStore {
  static async updateOne(query, update) {
    Object.assign(FakeStoryPublicationStore.story, update.$set || {});
  }
  static story = {};
}

class FakeFreshNewsStore {
  static items = [];
  static async find() {
    return this.items;
  }
}

test("fixture draft generation returns structured source-linked content", async () => {
  const item = {
    _id: { toString: () => "news-1" },
    headline: "Parliament approves election reform",
    excerpt: "Lawmakers approved a new election reform bill.",
    publisher: "Example News",
    sourceUrl: "https://example.com/story",
  };
  const story = {
    normalizedTopic: "Parliament election reform",
    category: "politics",
  };
  const result = await generateDraft({
    story,
    items: [item],
    providerConfig: { mode: "stub" },
  });
  assert.equal(result.provider, "stub");
  assert.equal(result.draft.category, "politics");
  assert.deepEqual(result.draft.sourceItemIds, ["news-1"]);
});

test("Gemini mode requires a configured API key", async () => {
  await assert.rejects(
    generateDraft({
      story: { normalizedTopic: "Test", category: "politics" },
      items: [],
      providerConfig: { mode: "gemini", apiKey: "" },
    }),
    /GEMINI_API_KEY is not configured/
  );
});

test("Gemini quota responses are marked retryable", async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: false,
    status: 429,
    text: async () => "quota exhausted",
  });
  try {
    await assert.rejects(
      generateDraft({
        story: { normalizedTopic: "Test", category: "politics" },
        items: [{
          _id: { toString: () => "news-1" },
          headline: "Test",
          excerpt: "Test",
          publisher: "Test",
          sourceUrl: "https://example.com/test",
          publishedAt: new Date(),
        }],
        providerConfig: { mode: "gemini", apiKey: "test-key" },
      }),
      (error) => error.status === 429 && error.retryable === true
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("six distinct fresh stories each produce valid fixture drafts", async () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const categories = ["politics", "ai", "cybersecurity", "markets"];
  for (let index = 0; index < 6; index += 1) {
    const category = categories[index % categories.length];
    const item = {
      _id: { toString: () => `news-${index}` },
      headline: `Distinct ${category} story ${index}`,
      excerpt: `Verified ${category} development was reported in story ${index}.`,
      publisher: "Fixture News",
      sourceUrl: `https://fixture.example/${category}/${index}`,
      publishedAt: new Date("2026-12-04T11:30:00Z"),
    };
    const story = {
      normalizedTopic: `Distinct ${category} story ${index}`,
      category,
    };
    const generated = await generateDraft({
      story,
      items: [item],
      providerConfig: { mode: "stub" },
    });
    assert.equal(
      validateDraft(generated.draft, story, [item], now),
      null
    );
  }
});

test("draft validation rejects unknown sources and unsupported category", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const item = {
    _id: { toString: () => "news-1" },
    headline: "Parliament approves election reform",
    excerpt: "Lawmakers approved a new election reform bill.",
    publishedAt: new Date("2026-12-04T11:00:00Z"),
  };
  const story = { category: "politics" };
  assert.equal(
    validateDraft(
      {
        title: "Parliament approves election reform",
        excerpt: "Lawmakers approved a new election reform bill.",
        body: "Parliament approved election reform after a legislative vote.",
        category: "markets",
        tags: ["politics"],
        sourceItemIds: ["news-1"],
      },
      story,
      [item],
      now
    ),
    "The draft category does not match the story category."
  );
  assert.equal(
    validateDraft(
      {
        title: "Parliament approves election reform",
        excerpt: "Lawmakers approved a new election reform bill.",
        body: "Parliament approved election reform after a legislative vote.",
        category: "politics",
        tags: ["politics"],
        sourceItemIds: ["unknown"],
      },
      story,
      [item],
      now
    ),
    "The draft references unknown or unsupported source items."
  );
});

test("automated publishing pauses and stale stories remain private", async () => {
  await FakeBlogPublicationStore.reset();
  FakeAudit.records = [];
  const now = new Date("2026-12-04T12:00:00Z");
  const item = {
    _id: { toString: () => "news-1" },
    sourceId: "source-1",
    headline: "Parliament approves election reform",
    excerpt: "Lawmakers approved a new election reform bill.",
    publisher: "Example News",
    sourceUrl: "https://example.com/story",
    publishedAt: new Date("2026-12-04T11:00:00Z"),
  };
  const story = {
    _id: { toString: () => "story-1" },
    newsItemIds: [item._id],
    normalizedTopic: "Parliament election reform",
    category: "politics",
    selectionStatus: "candidate",
  };
  FakeFreshNewsStore.items = [item];
  FakeSettings.enabled = false;
  await assert.rejects(
    publishAutomatedStory({
      story,
      NewsItemModel: FakeFreshNewsStore,
      StoryModel: FakeStoryPublicationStore,
      BlogModel: FakeAutomatedBlog,
      RevisionModel: FakeRevision,
      AuditEventModel: FakeAudit,
      SettingsModel: FakeSettings,
      now,
      generator: async () => ({
        draft: {
          title: "Parliament approves election reform",
          excerpt: "Lawmakers approved a new election reform bill.",
          body: "Parliament approved election reform after a legislative vote.",
          category: "politics",
          tags: ["politics"],
          sourceItemIds: ["news-1"],
        },
        provider: "stub",
        model: "fixture-stub",
      }),
    }),
    /Automatic publishing is paused/
  );
  assert.equal(FakeBlogPublicationStore.records.size, 0);

  FakeSettings.enabled = true;
  item.publishedAt = new Date("2026-12-02T11:59:59Z");
  await assert.rejects(
    publishAutomatedStory({
      story,
      NewsItemModel: FakeFreshNewsStore,
      StoryModel: FakeStoryPublicationStore,
      BlogModel: FakeAutomatedBlog,
      RevisionModel: FakeRevision,
      AuditEventModel: FakeAudit,
      SettingsModel: FakeSettings,
      now,
    }),
    /aged out/
  );
  assert.equal(FakeBlogPublicationStore.records.size, 0);
});

test("malformed drafts stay private and duplicate stories resolve once", async () => {
  await FakeBlogPublicationStore.reset();
  FakeAudit.records = [];
  FakeSettings.enabled = true;
  const now = new Date("2026-12-04T12:00:00Z");
  const item = {
    _id: { toString: () => "news-2" },
    sourceId: "source-2",
    headline: "Cybersecurity team ships a critical patch",
    excerpt: "A security team released a fix for affected systems.",
    publisher: "Example News",
    sourceUrl: "https://example.com/security",
    publishedAt: new Date("2026-12-04T11:00:00Z"),
  };
  const story = {
    _id: { toString: () => "story-2" },
    newsItemIds: [item._id],
    normalizedTopic: "Cybersecurity critical patch",
    category: "cybersecurity",
    selectionStatus: "candidate",
  };
  FakeFreshNewsStore.items = [item];
  await assert.rejects(
    publishAutomatedStory({
      story,
      NewsItemModel: FakeFreshNewsStore,
      StoryModel: FakeStoryPublicationStore,
      BlogModel: FakeAutomatedBlog,
      RevisionModel: FakeRevision,
      AuditEventModel: FakeAudit,
      SettingsModel: FakeSettings,
      now,
      generator: async () => ({
        draft: {
          title: "Cybersecurity team ships a patch",
          excerpt: "A security team released a fix.",
          body: "Cybersecurity teams shipped a critical fix for affected systems.",
          category: "cybersecurity",
          tags: ["cybersecurity"],
          sourceItemIds: ["unknown-source"],
        },
        provider: "stub",
        model: "fixture-stub",
      }),
    }),
    /Draft validation failed/
  );
  assert.equal(FakeBlogPublicationStore.records.size, 0);
  assert.ok(
    FakeAudit.records.some((event) => event.action === "automated.post.validation_failed")
  );

  const existing = {
    _id: "existing-post",
    storyId: story._id,
  };
  FakeBlogPublicationStore.records.set(existing._id, existing);
  const duplicate = await publishAutomatedStory({
    story,
    NewsItemModel: FakeFreshNewsStore,
    StoryModel: FakeStoryPublicationStore,
    BlogModel: FakeAutomatedBlog,
    RevisionModel: FakeRevision,
    AuditEventModel: FakeAudit,
    SettingsModel: FakeSettings,
    now,
  });
  assert.equal(duplicate.status, "duplicate");
  assert.equal(duplicate.postId, "existing-post");
});
