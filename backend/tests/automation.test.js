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
  static nextId = 1;
  static async findOne(query) {
    return Array.from(this.records.values()).find(
      (post) => String(post.storyId) === String(query.storyId)
    ) || null;
  }
  static async reset() {
    this.records.clear();
    this.nextId = 1;
  }
}

class FakeAutomatedBlog {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = `post-${FakeBlogPublicationStore.nextId++}`;
  }
  async save() {
    FakeBlogPublicationStore.records.set(this._id, this);
    return this;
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
    excerpt: "Lawmakers approved a new election reform bill after a lengthy debate.",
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
    /GEMINI_API_KEY or GEMINI_API_KEYS is not configured/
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
      (error) => error.status === 429 && error.quotaBlocked === true
    );
  } finally {
    global.fetch = originalFetch;
  }
});

function publicationFixture(category, index) {
  const material = {
    politics: {
      headline: "Parliament advances election reform package",
      excerpt: "Fixture News reported lawmakers approved election reform after a recorded vote. Parliament will publish an implementation schedule for local agencies next spring. The public notice also described the expected timeline and reviewed implementation responsibilities for regional offices.",
      title: "Lawmakers move election changes forward",
      excerptDraft: "Parliament approved a reform package, according to a published report.",
      body: "Fixture News reported legislators approved the election package after the recorded vote. According to Fixture News, parliament plans an implementation schedule for local agencies next spring.",
    },
    ai: {
      headline: "AI team adds document review model",
      excerpt: "Fixture News described a machine learning model that reviews documents, identifies patterns, and flags errors before analysts decide. Engineers said local chips will run the system and monthly updates are planned. The announcement outlined deployment steps, testing procedures, and oversight responsibilities for technical teams.",
      title: "New model scans documents for analysts",
      excerptDraft: "A machine learning system flags patterns and errors for review.",
      body: "Fixture News described an AI model applying machine learning to review documents and identify patterns before analysts decide. Engineers said local chips will operate the system, with monthly updates planned.",
    },
    cybersecurity: {
      headline: "Vendor patches network software flaw",
      excerpt: "Example Security identified a flaw in network software that exposes user accounts across affected installations. The vendor released a security patch and recommends administrators upgrade those systems. The advisory described affected versions, response steps, and additional guidance for technology teams.",
      title: "Vendor fixes flaw in network software",
      excerptDraft: "A patch addresses a vulnerability affecting user accounts.",
      body: "Example Security reported a network software flaw that could expose user accounts on affected installations. The vendor released a security patch, and administrators should upgrade the affected systems.",
    },
    markets: {
      headline: "Central bank leaves benchmark unchanged",
      excerpt: "Fixture News reported the central bank kept its benchmark interest rate at 4.5 percent on Thursday while consumer inflation slowed in the latest report. Investors reviewed officials' comments about future policy. The publication summarized recent economic indicators and monetary policy discussions.",
      title: "Central bank holds benchmark rate",
      excerptDraft: "Officials left borrowing costs unchanged as inflation slowed.",
      body: "Fixture News reported policymakers kept the benchmark interest rate at 4.5 percent on Thursday as consumer inflation slowed. Investors reviewed central bank officials' comments on future policy after the latest report.",
    },
  }[category];
  const item = {
    _id: { toString: () => `news-${index}` },
    sourceId: "fixture-source",
    headline: material.headline,
    excerpt: material.excerpt,
    publisher: category === "cybersecurity" ? "Example Security" : "Fixture News",
    sourceUrl: `https://fixture.example/${category}/${index}`,
    publishedAt: new Date("2026-12-04T11:30:00Z"),
  };
  return {
    item,
    draft: {
      title: material.title,
      excerpt: material.excerptDraft,
      body: material.body,
      category,
      tags: [category],
      sourceItemIds: [item._id.toString()],
    },
  };
}

test("six distinct fresh stories each produce valid fixture drafts", async () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const categories = ["politics", "ai", "cybersecurity", "markets"];
  for (let index = 0; index < 6; index += 1) {
    const category = categories[index % categories.length];
    const { item, draft } = publicationFixture(category, index);
    const story = {
      normalizedTopic: item.headline,
      category,
    };
    assert.equal(
      validateDraft(draft, story, [item], now),
      null
    );
  }
});

test("six distinct fresh fixture stories publish automatically without a daily cap", async () => {
  await FakeBlogPublicationStore.reset();
  FakeAudit.records = [];
  FakeSettings.enabled = true;
  const now = new Date("2026-12-04T12:00:00Z");
  const categories = ["politics", "ai", "cybersecurity", "markets"];

  for (let index = 0; index < 6; index += 1) {
    const category = categories[index % categories.length];
    const { item, draft } = publicationFixture(category, index);
    const story = {
      _id: `publish-story-${index}`,
      newsItemIds: [item._id],
      normalizedTopic: item.headline,
      category,
      selectionStatus: "candidate",
    };
    FakeFreshNewsStore.items = [item];
    const result = await publishAutomatedStory({
      story,
      NewsItemModel: FakeFreshNewsStore,
      StoryModel: FakeStoryPublicationStore,
      BlogModel: FakeAutomatedBlog,
      RevisionModel: FakeRevision,
      AuditEventModel: FakeAudit,
      SettingsModel: FakeSettings,
      now,
      generator: async () => ({ draft, provider: "fixture", model: "fixture" }),
    });
    assert.equal(result.status, "published");
  }

  assert.equal(FakeBlogPublicationStore.records.size, 6);
  assert.ok(Array.from(FakeBlogPublicationStore.records.values()).every((post) => post.status === "published"));
  assert.equal(FakeAudit.records.filter((event) => event.action === "automated.post.published").length, 6);
});

test("thin source material skips generation and records a readable failure", async () => {
  await FakeBlogPublicationStore.reset();
  FakeAudit.records = [];
  FakeSettings.enabled = true;
  const item = {
    _id: { toString: () => "thin-news" },
    sourceId: "fixture-source",
    headline: "Brief technology update",
    excerpt: "A short summary only.",
    publisher: "Fixture News",
    sourceUrl: "https://fixture.example/thin",
    publishedAt: new Date("2026-12-04T11:30:00Z"),
  };
  const story = {
    _id: "thin-story",
    newsItemIds: [item._id],
    normalizedTopic: "Brief technology update",
    category: "ai",
    selectionStatus: "candidate",
  };
  let generatorCalled = false;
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
      now: new Date("2026-12-04T12:00:00Z"),
      generator: async () => {
        generatorCalled = true;
        throw new Error("Generation should have been skipped.");
      },
    }),
    /Source material is too thin/
  );

  assert.equal(generatorCalled, false);
  assert.equal(FakeBlogPublicationStore.records.size, 0);
  assert.ok(FakeAudit.records.some((event) => event.action === "automated.post.source_insufficient"));
});

test("draft validation rejects unknown sources and unsupported category", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const item = {
    _id: { toString: () => "news-1" },
    headline: "Parliament approves election reform",
    excerpt: "Lawmakers approved a new election reform bill after a lengthy debate.",
    publisher: "Example News",
    publishedAt: new Date("2026-12-04T11:00:00Z"),
  };
  const story = { category: "politics" };
  assert.equal(
    validateDraft(
      {
        title: "Parliament approves election reform",
        excerpt: "Lawmakers approved a new election reform bill after a lengthy debate.",
        body: "Example News reported lawmakers approved election reform after a lengthy debate. Officials confirmed the bill passed following a legislative vote.",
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
        excerpt: "Lawmakers approved a new election reform bill after a lengthy debate.",
        body: "Example News reported lawmakers approved election reform after a lengthy debate. Officials confirmed the bill passed following a legislative vote.",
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

test("validator checks originality, claim support, political attribution, and market guidance", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const item = {
    _id: { toString: () => "news-market" },
    headline: "Central bank holds interest rate at 4.5 percent",
    excerpt: "Example News reports that the central bank held its benchmark interest rate at 4.5 percent on Thursday as inflation eased. Investors reviewed central bank comments about future policy after the latest report.",
    publisher: "Example News",
    publishedAt: new Date("2026-12-04T11:00:00Z"),
  };
  const story = { category: "markets" };
  const valid = {
    title: "Central bank keeps borrowing costs unchanged",
    excerpt: "Policy makers left the benchmark rate at 4.5 percent on Thursday.",
    body: "Example News reported policy makers left the benchmark rate at 4.5 percent on Thursday as inflation eased. Investors reviewed central bank comments about future policy after the latest report.",
    category: "markets",
    tags: ["markets"],
    sourceItemIds: ["news-market"],
  };
  assert.equal(validateDraft(valid, story, [item], now), null);
  assert.match(validateDraft({ ...valid, body: item.excerpt }, story, [item], now), /similar to source wording/);
  assert.match(
    validateDraft({ ...valid, body: "Example News reported policy makers left the benchmark rate at 99 percent on Thursday as inflation eased. The decision keeps borrowing costs unchanged while officials assess recent price trends." }, story, [item], now),
    /number or statistic that does not appear/
  );
  assert.match(
    validateDraft({ ...valid, body: "Example News reported that officials left the central bank's benchmark rate unchanged on Thursday. Central bank officials plan to close five branches next month after reviewing lending reports." }, story, [item], now),
    /not sufficiently supported/
  );
  assert.match(
    validateDraft({ ...valid, body: "Example News reported policy makers left the benchmark rate unchanged. Officials reviewed inflation and lending conditions this week." }, story, [item], now),
    /not sufficiently supported|reporting period|two substantive/
  );
  assert.match(
    validateDraft({ ...valid, body: "Example News reported the central bank held its rate at 4.5 percent on Thursday and investors should buy bank shares. Example News reported officials at the central bank discussed future policy after the latest inflation report on Thursday." }, story, [item], now),
    /investment recommendations/
  );
});

test("validator requires named attribution for political claims", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const item = {
    _id: { toString: () => "news-politics" },
    headline: "Parliament approves election reform bill",
    excerpt: "Lawmakers approved a new election reform bill after a lengthy debate. Parliament passed the bill following a legislative vote.",
    publisher: "Example News",
    publishedAt: new Date("2026-12-04T11:00:00Z"),
  };
  const draft = {
    title: "Parliament passes election reform",
    excerpt: "Lawmakers approved a bill after debate.",
    body: "Example News reported that lawmakers approved the election reform bill after a lengthy debate. Example News reported that parliament passed the bill following a recorded legislative vote.",
    category: "politics",
    tags: ["politics"],
    sourceItemIds: ["news-politics"],
  };
  assert.equal(validateDraft(draft, { category: "politics" }, [item], now), null);
  assert.match(
    validateDraft({ ...draft, body: "Lawmakers approved the election reform bill after a lengthy debate during a recorded session. Parliament passed the bill following a recorded legislative vote in the chamber." }, { category: "politics" }, [item], now),
    /attribute reported facts/
  );
});

test("validator requires cybersecurity mitigation details", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const item = {
    _id: { toString: () => "news-cyber" },
    headline: "Vendor fixes flaw in network software",
    excerpt: "Example Security reported the vendor released a patch for a flaw in its network software on Friday.",
    publisher: "Example Security",
    publishedAt: new Date("2026-12-04T11:00:00Z"),
  };
  const draft = {
    title: "Vendor patches network software flaw",
    excerpt: "A vendor released a patch on Friday.",
    body: "Example Security reported the vendor released a patch for a flaw in its network software on Friday. Example Security reported the update addresses the issue for affected customers and administrators can install the patch.",
    category: "cybersecurity",
    tags: ["security"],
    sourceItemIds: ["news-cyber"],
  };
  assert.equal(validateDraft(draft, { category: "cybersecurity" }, [item], now), null);
  assert.match(
    validateDraft({ ...draft, body: "Example Security reported a network software flaw on Friday. The issue affected many customers across its systems." }, { category: "cybersecurity" }, [item], now),
    /two substantive|mitigation/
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
    excerpt: "Lawmakers approved a new election reform bill after a lengthy debate.",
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
          excerpt: "Lawmakers approved a new election reform bill after a lengthy debate.",
          body: "Example News reported lawmakers approved election reform after a lengthy debate. Officials confirmed the bill passed following a legislative vote.",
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
    excerpt: "A security team released a fix for affected systems. The vendor identified affected versions, described the observed operational impact, published response guidance, and provided remediation information for administrators reviewing the incident.",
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
  const rejectedPost = Array.from(FakeBlogPublicationStore.records.values())[0];
  assert.equal(FakeBlogPublicationStore.records.size, 1);
  assert.equal(rejectedPost.status, "draft");
  assert.equal(rejectedPost.origin, "automated");
  assert.match(rejectedPost.validationResult, /unknown or unsupported source items/);
  assert.equal(rejectedPost.publishedRevisionId, undefined);
  assert.ok(
    FakeAudit.records.some((event) => event.action === "automated.post.validation_failed")
  );

  await FakeBlogPublicationStore.reset();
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

test("Grok provider stays disabled by default and records metadata when opted in", async () => {
  await assert.rejects(
    generateDraft({
      story: { normalizedTopic: "Test", category: "politics" },
      items: [],
      providerConfig: { mode: "grok", grokEnabled: false, apiKey: "xai-key" },
    }),
    /opt-in and disabled by default/
  );

  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      choices: [{
        message: {
          content: JSON.stringify({
            title: "Test title",
            excerpt: "Test excerpt",
            body: "Test body",
            category: "politics",
            tags: ["politics"],
            sourceItemIds: ["news-1"],
          }),
        },
      }],
      usage: { total_tokens: 42 },
    }),
  });
  try {
    const result = await generateDraft({
      story: { normalizedTopic: "Test", category: "politics" },
      items: [{
        _id: { toString: () => "news-1" },
        headline: "Test",
        excerpt: "Test",
        publisher: "Test",
        sourceUrl: "https://example.com/test",
        publishedAt: new Date(),
      }],
      providerConfig: { mode: "grok", grokEnabled: true, apiKey: "xai-key", model: "grok-3-mini" },
    });
    assert.equal(result.provider, "grok");
    assert.equal(result.model, "grok-3-mini");
    assert.deepEqual(result.usage, { total_tokens: 42 });
  } finally {
    global.fetch = originalFetch;
  }
});
