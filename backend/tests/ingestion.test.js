const assert = require("node:assert/strict");
const { test } = require("node:test");
const { fetchRssItems } = require("../ingestion/adapters/rss");
const { fetchGdeltItems } = require("../ingestion/adapters/gdelt");
const {
  canonicalizeUrl,
  hasReliableTimestamp,
  headlineSimilarity,
  isFreshPublication,
} = require("../ingestion/normalization");
const { ingestSource } = require("../ingestion/pipeline");
const { createWorker } = require("../jobs/worker");
const {
  claimNextJob,
  enqueueDueSourceJobs,
  failJob,
} = require("../jobs/queue");
const {
  isPublicIp,
  safeFetchText,
  validateSourceUrl,
} = require("../ingestion/safe-fetch");

class FakeQuery {
  constructor(values) {
    this.values = values;
  }

  sort() {
    return this;
  }

  limit(count) {
    this.values = this.values.slice(0, count);
    return this;
  }

  then(resolve, reject) {
    return Promise.resolve(this.values).then(resolve, reject);
  }
}

class FakeNewsItemModel {
  static records = new Map();
  static nextId = 1;

  static async updateOne(query, update, options = {}) {
    let item =
      this.records.get(query.canonicalUrl) ||
      Array.from(this.records.values()).find(
        (candidate) =>
          candidate._id === query._id ||
          (candidate.sourceId === query.sourceId &&
            candidate.providerId === query.providerId)
      );
    const inserted = !item && options.upsert;
    if (inserted) {
      item = {
        ...update.$setOnInsert,
        _id: String(this.nextId++),
        sourceIds: [],
        supportingSources: [],
        storyId: null,
      };
      this.records.set(item.canonicalUrl, item);
    }
    if (!item) {
      return { modifiedCount: 0, upsertedCount: 0 };
    }
    for (const [field, value] of Object.entries(update.$addToSet || {})) {
      if (!item[field].some((existing) => JSON.stringify(existing) === JSON.stringify(value))) {
        item[field].push(value);
      }
    }
    Object.assign(item, update.$set || {});
    return { modifiedCount: 1, upsertedCount: inserted ? 1 : 0 };
  }

  static async findOne(query) {
    return (
      this.records.get(query.canonicalUrl) ||
      Array.from(this.records.values()).find(
        (candidate) =>
          candidate._id === query._id ||
          (candidate.sourceId === query.sourceId &&
            candidate.providerId === query.providerId)
      ) ||
      null
    );
  }

  static reset() {
    this.records.clear();
    this.nextId = 1;
  }
}

class FakeStoryModel {
  static records = new Map();
  static nextId = 1;

  static find({ category, freshnessAt }) {
    return new FakeQuery(
      Array.from(this.records.values()).filter(
        (story) => story.category === category && story.freshnessAt >= freshnessAt.$gte
      )
    );
  }

  static async updateOne({ _id }, update) {
    const story = Array.from(this.records.values()).find(
      (candidate) => candidate._id === _id
    );
    if (!story) {
      return { modifiedCount: 0 };
    }
    for (const [field, value] of Object.entries(update.$addToSet || {})) {
      if (!story[field].includes(value)) {
        story[field].push(value);
      }
    }
    for (const [field, value] of Object.entries(update.$max || {})) {
      if (!story[field] || story[field] < value) {
        story[field] = value;
      }
    }
    Object.assign(story, update.$set || {});
    return { modifiedCount: 1 };
  }

  static async findOneAndUpdate({ dedupeKey }, update) {
    let story = Array.from(this.records.values()).find(
      (candidate) => candidate.dedupeKey === dedupeKey
    );
    if (!story) {
      story = {
        ...update.$setOnInsert,
        _id: String(this.nextId++),
        newsItemIds: [],
      };
      this.records.set(story._id, story);
    }
    for (const [field, value] of Object.entries(update.$addToSet || {})) {
      if (!story[field].includes(value)) {
        story[field].push(value);
      }
    }
    return story;
  }

  static async findOne({ dedupeKey }) {
    return Array.from(this.records.values()).find(
      (story) => story.dedupeKey === dedupeKey
    );
  }

  static reset() {
    this.records.clear();
    this.nextId = 1;
  }
}

class FakeJobModel {
  static records = new Map();
  static nextId = 1;

  static async updateMany() {
    return { modifiedCount: 0 };
  }

  static async updateOne(query, update, options = {}) {
    if (options.upsert) {
      const existing = this.records.get(query.idempotencyKey);
      if (existing) {
        return { upsertedCount: 0 };
      }
      const newJob = {
        ...update.$setOnInsert,
        _id: String(this.nextId++),
        attemptCount: 0,
      };
      this.records.set(query.idempotencyKey, newJob);
      return { upsertedCount: 1 };
    }

    const job = Array.from(this.records.values()).find(
      (candidate) =>
        candidate._id === query._id &&
        candidate.status === query.status &&
        candidate.lockedBy === query.lockedBy
    );
    if (!job) {
      return { modifiedCount: 0 };
    }
    Object.assign(job, update.$set || {});
    return { modifiedCount: 1 };
  }

  static async exists({ entityId, status }) {
    return (
      Array.from(this.records.values()).some(
        (job) => job.entityId === entityId && status.$in.includes(job.status)
      ) || null
    );
  }

  static async findOneAndUpdate(filter, update) {
    const now = update.$set.startedAt;
    const allowedTypes = filter.type?.$in;
    const job = Array.from(this.records.values()).find(
      (candidate) =>
        (!allowedTypes || allowedTypes.includes(candidate.type)) &&
        candidate.status === "queued" &&
        candidate.runAt <= now
    );
    if (!job) {
      return null;
    }
    Object.assign(job, update.$set);
    job.attemptCount += update.$inc.attemptCount;
    return job;
  }

  static async reset() {
    this.records.clear();
    this.nextId = 1;
  }
}

test("canonical URLs discard tracking values and headlines are compared by tokens", () => {
  assert.equal(
    canonicalizeUrl("https://www.example.com/news/story/?utm_source=feed&id=8#top"),
    "https://example.com/news/story?id=8"
  );
  assert.ok(
    headlineSimilarity(
      "Parliament approves election reform bill",
      "Parliament approves the election reform bill"
    ) > 0.7
  );
});

test("freshness accepts the 24-hour boundary and rejects future or stale dates", () => {
  const now = new Date("2026-12-03T12:00:00.000Z");
  assert.equal(
    isFreshPublication("2026-12-02T12:00:00.000Z", now),
    true
  );
  assert.equal(
    isFreshPublication("2026-12-02T11:59:59.999Z", now),
    false
  );
  assert.equal(
    isFreshPublication("2026-12-03T12:00:00.001Z", now),
    false
  );
  assert.equal(hasReliableTimestamp("2026-12-03T11:00:00"), false);
  assert.equal(hasReliableTimestamp("2026-12-03T11:00:00Z"), true);
});

test("safe source fetching blocks private addresses and redirects", async () => {
  assert.equal(isPublicIp("8.8.8.8"), true);
  assert.equal(isPublicIp("10.0.0.1"), false);
  assert.equal(isPublicIp("::1"), false);
  assert.equal(isPublicIp("2606:4700:4700::1111"), true);
  assert.throws(() => validateSourceUrl("https://example.com:8443/feed"), /custom ports/);

  await assert.rejects(
    safeFetchText("http://127.0.0.1/feed", {
      fetchImpl: async () => {
        throw new Error("Must not fetch private addresses.");
      },
    }),
    /not publicly routable|private or reserved/
  );

  await assert.rejects(
    safeFetchText("https://public.example/feed", {
      lookup: async () => [{ address: "8.8.8.8", family: 4 }],
      fetchImpl: async () =>
        new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data" },
        }),
    }),
    /not publicly routable|private or reserved/
  );

  await assert.rejects(
    safeFetchText("https://private.example/feed", {
      lookup: async () => [{ address: "10.0.0.8", family: 4 }],
      fetchImpl: async () => {
        throw new Error("Must not fetch private DNS results.");
      },
    }),
    /private or reserved/
  );

  await assert.rejects(
    safeFetchText("https://public.example/feed", {
      lookup: async () => [{ address: "8.8.8.8", family: 4 }],
      maxBytes: 3,
      fetchImpl: async () =>
        new Response("large", { headers: { "content-type": "application/rss+xml" } }),
    }),
    /size limit/
  );
});

test("RSS ingestion deduplicates URLs and groups similar headlines", async () => {
  FakeNewsItemModel.reset();
  FakeStoryModel.reset();
  const now = new Date("2026-12-03T12:00:00.000Z");
  const xml = `<?xml version="1.0"?>
    <rss version="2.0"><channel><title>Example Publisher</title>
      <item>
        <title>Parliament approves election reform bill after debate</title>
        <link>https://www.example.com/election-reform?utm_source=rss</link>
        <guid>story-1</guid><pubDate>Thu, 03 Dec 2026 11:30:00 GMT</pubDate>
        <description>The parliament approved a new national election reform bill.</description>
      </item>
      <item>
        <title>Parliament approves election reform bill after long debate</title>
        <link>https://example.com/election-reform-copy</link>
        <guid>story-2</guid><pubDate>Thu, 03 Dec 2026 11:20:00 GMT</pubDate>
        <description>Lawmakers approved election reform after a long debate in parliament.</description>
      </item>
      <item>
        <title>Old election report</title>
        <link>https://example.com/old-story</link>
        <guid>old-story</guid><pubDate>Wed, 02 Dec 2026 11:59:59 GMT</pubDate>
        <description>This old report should not be ingested.</description>
      </item>
      <item>
        <title>Election report with no timezone</title>
        <link>https://example.com/unknown-time</link>
        <guid>unknown-time</guid><pubDate>2026-12-03T11:00:00</pubDate>
        <description>The publication timezone is unknown.</description>
      </item>
    </channel></rss>`;
  const source = {
    _id: "source-1",
    type: "rss",
    feedUrl: "https://example.com/feed.xml",
    categories: ["politics"],
    permittedContentScope: "summary",
    maxItemsPerPoll: 50,
  };
  const safeFetch = async () => ({ body: xml });
  const items = await fetchRssItems(source, { safeFetch, now });
  assert.equal(items.length, 2);

  const result = await ingestSource(source, {
    NewsItemModel: FakeNewsItemModel,
    StoryModel: FakeStoryModel,
    safeFetch,
    now,
  });
  assert.equal(result.discovered, 2);
  assert.equal(result.newItems, 1);
  assert.equal(result.duplicates, 1);
  assert.equal(FakeNewsItemModel.records.size, 2);
  assert.equal(FakeStoryModel.records.size, 1);

  const storedStories = Array.from(FakeStoryModel.records.values());
  assert.equal(storedStories[0].newsItemIds.length, 2);

  const repeated = await ingestSource(source, {
    NewsItemModel: FakeNewsItemModel,
    StoryModel: FakeStoryModel,
    safeFetch,
    now,
  });
  assert.equal(repeated.duplicates, 2);
  assert.equal(FakeStoryModel.records.size, 1);
});

test("GDELT discovery requires the publisher's publication timestamp", async () => {
  const now = new Date("2026-12-03T12:00:00.000Z");
  const source = {
    categories: ["politics"],
    permittedContentScope: "summary",
    maxItemsPerPoll: 50,
  };
  let publisherPageReads = 0;
  const safeFetch = async (input) => {
    if (new URL(input).hostname === "api.gdeltproject.org") {
      return {
        body: JSON.stringify({
          articles: [
            {
              url: "https://publisher.example/election",
              title: "Parliament approves election reform",
              seendate: "20261203T110000Z",
            },
          ],
        }),
      };
    }

    publisherPageReads += 1;
    return {
      body: `<html><head>
        <meta property="article:published_time" content="2026-12-03T11:00:00Z">
        <meta name="description" content="Parliament approved legislation changing election rules.">
        <meta property="og:site_name" content="Publisher">
        <link rel="canonical" href="https://www.publisher.example/election?utm_source=gdelt">
      </head></html>`,
    };
  };

  const result = await fetchGdeltItems(source, { safeFetch, now });
  assert.equal(publisherPageReads, 1);
  assert.equal(result.warnings.length, 0);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].publishedAt.toISOString(), "2026-12-03T11:00:00.000Z");
  assert.equal(result.items[0].canonicalUrl, "https://publisher.example/election");

  const noPublisherTimestamp = await fetchGdeltItems(source, {
    now,
    safeFetch: async (input) => {
      if (new URL(input).hostname === "api.gdeltproject.org") {
        return {
          body: JSON.stringify({
            articles: [
              {
                url: "https://publisher.example/no-date",
                title: "Election report without publisher time",
                seendate: "20261203T110000Z",
              },
            ],
          }),
        };
      }
      return {
        body: `<html>
          <meta property="article:published_time" content="2026-12-03T11:00:00">
          <meta name="description" content="A report with no reliable published time.">
        </html>`,
      };
    },
  });
  assert.equal(noPublisherTimestamp.items.length, 0);
});

test("daily source jobs enqueue once and leases make retries durable", async () => {
  await FakeJobModel.reset();
  const source = {
    _id: "source-1",
    enabled: true,
    pollingIntervalMinutes: 1440,
    lastFetchAt: null,
  };
  const SourceModel = {
    find: async () => [source],
  };
  const SettingsModel = {
    findOneAndUpdate: async () => ({ enabled: true, dailyRunTimeUtc: "09:00" }),
  };
  const beforeSchedule = await enqueueDueSourceJobs({
    SourceModel,
    JobModel: FakeJobModel,
    SettingsModel,
    now: new Date("2026-12-03T08:59:00.000Z"),
  });
  assert.equal(beforeSchedule, 0);

  const scheduledNow = new Date("2026-12-03T09:00:00.000Z");
  assert.equal(
    await enqueueDueSourceJobs({
      SourceModel,
      JobModel: FakeJobModel,
      SettingsModel,
      now: scheduledNow,
    }),
    1
  );
  assert.equal(
    await enqueueDueSourceJobs({
      SourceModel,
      JobModel: FakeJobModel,
      SettingsModel,
      now: scheduledNow,
    }),
    0
  );

  const claimed = await claimNextJob({
    JobModel: FakeJobModel,
    workerId: "test-worker",
    now: scheduledNow,
  });
  assert.equal(claimed.status, "running");
  assert.equal(claimed.attemptCount, 1);
  assert.equal(
    await claimNextJob({
      JobModel: FakeJobModel,
      workerId: "second-worker",
      now: scheduledNow,
    }),
    null
  );

  const retryState = await failJob({
    JobModel: {
      updateOne: async (filter, update) => {
        Object.assign(claimed, update.$set);
        return { modifiedCount: 1 };
      },
    },
    job: claimed,
    workerId: "test-worker",
    error: new Error("Temporary source error"),
    now: scheduledNow,
  });
  assert.equal(retryState, "queued");
  assert.equal(claimed.runAt.getTime(), scheduledNow.getTime() + 60 * 1000);
  assert.equal(
    await claimNextJob({
      JobModel: FakeJobModel,
      workerId: "test-worker",
      now: new Date(scheduledNow.getTime() + 30 * 1000),
    }),
    null
  );
  const retryClaim = await claimNextJob({
    JobModel: FakeJobModel,
    workerId: "test-worker",
    now: new Date(scheduledNow.getTime() + 60 * 1000),
  });
  assert.equal(retryClaim.attemptCount, 2);

  await FakeJobModel.reset();
  const hourlySource = {
    _id: "source-hourly",
    enabled: true,
    pollingIntervalMinutes: 60,
    lastFetchAt: null,
  };
  assert.equal(
    await enqueueDueSourceJobs({
      SourceModel: { find: async () => [hourlySource] },
      JobModel: FakeJobModel,
      SettingsModel,
      now: new Date("2026-12-03T08:15:00.000Z"),
    }),
    1
  );
  assert.equal(
    await enqueueDueSourceJobs({
      SourceModel: { find: async () => [hourlySource] },
      JobModel: FakeJobModel,
      SettingsModel,
      now: new Date("2026-12-03T08:15:15.000Z"),
    }),
    0
  );
});

test("daily sources still run at schedule after an earlier same-day fetch", async () => {
  await FakeJobModel.reset();
  const scheduledAt = new Date("2026-12-03T14:06:00.000Z");
  const source = {
    _id: "source-checked-earlier",
    enabled: true,
    pollingIntervalMinutes: 1440,
    lastFetchAt: new Date("2026-12-03T09:01:00.000Z"),
  };
  const SettingsModel = {
    findOneAndUpdate: async () => ({ enabled: true, dailyRunTimeUtc: "14:06" }),
  };
  assert.equal(
    await enqueueDueSourceJobs({
      SourceModel: { find: async () => [source] },
      JobModel: FakeJobModel,
      SettingsModel,
      now: scheduledAt,
    }),
    1
  );
  const queued = FakeJobModel.records.get("daily:source-checked-earlier:2026-12-03");
  assert.equal(queued.runAt.getTime(), scheduledAt.getTime());

  await FakeJobModel.reset();
  const sourceFetchedAfterSchedule = {
    ...source,
    _id: "source-fetched-after-schedule",
    lastFetchAt: new Date("2026-12-03T14:10:00.000Z"),
  };
  assert.equal(
    await enqueueDueSourceJobs({
      SourceModel: { find: async () => [sourceFetchedAfterSchedule] },
      JobModel: FakeJobModel,
      SettingsModel,
      now: new Date("2026-12-03T14:15:00.000Z"),
    }),
    0
  );
});

test("fresh automation settings stay paused until the release gate is enabled", async () => {
  await FakeJobModel.reset();
  let sourcePolls = 0;
  let settings;
  const SettingsModel = {
    findOneAndUpdate: async (_filter, update) => {
      settings ||= { ...update.$setOnInsert };
      return settings;
    },
  };
  const enqueued = await enqueueDueSourceJobs({
    SourceModel: { find: async () => { sourcePolls += 1; return []; } },
    JobModel: FakeJobModel,
    SettingsModel,
    now: new Date("2026-12-03T09:00:00.000Z"),
  });

  assert.equal(settings.enabled, false);
  assert.equal(enqueued, 0);
  assert.equal(sourcePolls, 0);
});

test("permanent automation validation failures become visible terminal jobs immediately", async () => {
  const job = {
    _id: "invalid-draft-job",
    status: "running",
    lockedBy: "test-worker",
    attemptCount: 1,
    maxAttempts: 5,
    runAt: new Date("2026-12-03T09:00:00.000Z"),
  };
  const error = new Error("Draft validation failed: unsupported claim.");
  error.permanent = true;

  const status = await failJob({
    JobModel: {
      updateOne: async (_filter, update) => {
        Object.assign(job, update.$set);
        return { modifiedCount: 1 };
      },
    },
    job,
    workerId: "test-worker",
    error,
    now: new Date("2026-12-03T09:01:00.000Z"),
  });

  assert.equal(status, "failed");
  assert.equal(job.status, "failed");
  assert.match(job.lastError, /unsupported claim/);
  assert.ok(job.finishedAt);
});

test("worker processes a claimed RSS job and records its outcome", async () => {
  await FakeJobModel.reset();
  FakeNewsItemModel.reset();
  FakeStoryModel.reset();
  const now = new Date();
  const job = {
    _id: "worker-job",
    type: "ingest-source",
    entityId: "worker-source",
    idempotencyKey: "worker-test",
    status: "queued",
    runAt: new Date(now.getTime() - 1000),
    attemptCount: 0,
    maxAttempts: 5,
  };
  FakeJobModel.records.set(job.idempotencyKey, job);

  const source = {
    _id: "worker-source",
    type: "rss",
    enabled: true,
    feedUrl: "https://publisher.example/rss",
    categories: ["politics"],
    permittedContentScope: "summary",
    maxItemsPerPoll: 10,
    async save() {},
  };
  const SourceModel = {
    findById: async () => source,
    async updateOne() {
      return { modifiedCount: 1 };
    },
  };
  const xml = `<rss version="2.0"><channel><title>Publisher</title><item>
    <title>Election commission announces new voting rules</title>
    <link>https://publisher.example/voting-rules</link>
    <guid>worker-story</guid><pubDate>${now.toUTCString()}</pubDate>
    <description>Officials announced changes to the country's voting rules.</description>
  </item></channel></rss>`;
  const logMessages = [];
  const worker = createWorker({
    JobModel: FakeJobModel,
    NewsItemModel: FakeNewsItemModel,
    SourceModel,
    StoryModel: FakeStoryModel,
    workerId: "worker-test",
    safeFetch: async () => ({ body: xml }),
    logger: {
      info(message) {
        logMessages.push(message);
      },
      error(message) {
        logMessages.push(message);
      },
    },
  });

  assert.equal(await worker.processOneJob(now), true);
  assert.equal(job.status, "succeeded");
  assert.equal(source.lastFetchStatus, "success", logMessages.join("\n"));
  assert.equal(FakeNewsItemModel.records.size, 1);
  assert.equal(FakeStoryModel.records.size, 1);
});



test("paused automation skips enqueueing and claiming generate-post jobs", async () => {
  await FakeJobModel.reset();
  const now = new Date("2026-12-03T12:00:00.000Z");
  const { enqueueCandidateStoryJobs } = require("../jobs/queue");
  const SettingsModel = {
    findOneAndUpdate: async () => ({ enabled: false, dailyRunTimeUtc: "09:00" }),
  };
  const StoryModel = {
    find: () => ({
      sort: async () => [{ _id: "story-1", freshnessAt: now, selectionStatus: "candidate" }],
    }),
  };

  const enqueued = await enqueueCandidateStoryJobs({
    JobModel: FakeJobModel,
    StoryModel,
    SettingsModel,
    now,
  });
  assert.equal(enqueued, 0);

  FakeJobModel.records.set("generate:story-1", {
    _id: "gen-job-1",
    type: "generate-post",
    entityId: "story-1",
    idempotencyKey: "generate:story-1",
    status: "queued",
    runAt: new Date(now.getTime() - 1000),
    attemptCount: 0,
    maxAttempts: 5,
  });

  const worker = createWorker({
    JobModel: FakeJobModel,
    NewsItemModel: FakeNewsItemModel,
    SourceModel: { find: async () => [], findOneAndUpdate: async () => ({}) },
    StoryModel: FakeStoryModel,
    SettingsModel,
    workerId: "paused-worker",
  });
  await worker.tick(now);
  assert.equal(FakeJobModel.records.get("generate:story-1").status, "queued");
  assert.equal(FakeJobModel.records.get("generate:story-1").attemptCount, 0);
});

test("candidate generation waits until the configured daily run time", async () => {
  await FakeJobModel.reset();
  const { enqueueCandidateStoryJobs } = require("../jobs/queue");
  const SettingsModel = {
    findOneAndUpdate: async () => ({ enabled: true, dailyRunTimeUtc: "09:00" }),
  };
  const now = new Date("2026-12-03T08:59:00.000Z");
  const StoryModel = {
    find: () => ({
      sort: async () => [{ _id: "story-scheduled", freshnessAt: now, selectionStatus: "candidate" }],
    }),
  };

  assert.equal(
    await enqueueCandidateStoryJobs({
      JobModel: FakeJobModel,
      StoryModel,
      SettingsModel,
      now,
    }),
    0
  );
  assert.equal(FakeJobModel.records.size, 0);
  assert.equal(
    await enqueueCandidateStoryJobs({
      JobModel: FakeJobModel,
      StoryModel,
      SettingsModel,
      now: new Date("2026-12-03T09:00:00.000Z"),
    }),
    1
  );
});

test("saved daily run time takes precedence over the environment default", async () => {
  await FakeJobModel.reset();
  const previousRunTime = process.env.DAILY_RUN_TIME_UTC;
  process.env.DAILY_RUN_TIME_UTC = "12:00";
  try {
    const enqueued = await enqueueDueSourceJobs({
      SourceModel: {
        find: async () => [
          {
            _id: "source-admin-schedule",
            enabled: true,
            pollingIntervalMinutes: 1440,
            lastFetchAt: null,
          },
        ],
      },
      JobModel: FakeJobModel,
      SettingsModel: {
        findOneAndUpdate: async () => ({ enabled: true, dailyRunTimeUtc: "09:00" }),
      },
      now: new Date("2026-12-03T09:00:00.000Z"),
    });

    assert.equal(enqueued, 1);
  } finally {
    if (previousRunTime === undefined) {
      delete process.env.DAILY_RUN_TIME_UTC;
    } else {
      process.env.DAILY_RUN_TIME_UTC = previousRunTime;
    }
  }
});

test("classifyCategory resolves dominant category on multi-topic items", () => {
  const { classifyCategory } = require("../ingestion/normalization");
  assert.equal(
    classifyCategory("Artificial intelligence machine learning LLM chip stock market", ["ai", "markets"]),
    "ai"
  );
});
