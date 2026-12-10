const express = require("express");
const mongoose = require("mongoose");
const { requireAuth, requireAdmin, requireCsrf } = require("../auth");
const {
  enqueueManualSourceJob,
  enqueueDueSourceJobs,
  enqueueCandidateStoryJobs,
  nextScheduledRun,
} = require("../jobs/queue");
const Source = require("../models/Source");
const Job = require("../models/Job");
const AutomationSettings = require("../models/AutomationSettings");
const Blog = require("../models/Blog");
const PostRevision = require("../models/PostRevision");
const AuditEvent = require("../models/AuditEvent");
const User = require("../models/User");
const NewsItem = require("../models/NewsItem");
const Story = require("../models/Story");
const { resolvePublicAddress, validateSourceUrl } = require("../ingestion/safe-fetch");
const { withMongoTransaction, createInSession, queryInSession } = require("../db/transaction");

const { getGeminiKeysHealthHandler } = require("../controllers/geminiController");

const categories = new Set(["politics", "ai", "cybersecurity", "markets"]);
const contentScopes = new Set(["headline", "summary", "full-text"]);
const sourceFields = [
  "name",
  "type",
  "feedUrl",
  "systemKey",
  "enabled",
  "categories",
  "permittedContentScope",
  "pollingIntervalMinutes",
  "maxItemsPerPoll",
  "lastFetchAt",
  "lastFetchStatus",
  "lastFetchError",
  "consecutiveFetchFailures",
];

function serializeSource(source) {
  return {
    id: source._id.toString(),
    ...Object.fromEntries(
      sourceFields.map((field) => [field, source[field] === undefined ? null : source[field]])
    ),
  };
}

function validateSourceInput(input, partial = false) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return "Provide source settings.";
  }
  const allowedFields = new Set([
    "name",
    "feedUrl",
    "enabled",
    "categories",
    "permittedContentScope",
    "pollingIntervalMinutes",
    "maxItemsPerPoll",
  ]);
  if (Object.keys(input).some((field) => !allowedFields.has(field))) {
    return "One or more source settings are not editable.";
  }
  if (!partial && (typeof input.name !== "string" || typeof input.feedUrl !== "string")) {
    return "A source name and feed URL are required.";
  }
  if (
    input.name !== undefined &&
    (typeof input.name !== "string" || !input.name.trim() || input.name.length > 120)
  ) {
    return "Source name must be between 1 and 120 characters.";
  }
  if (input.enabled !== undefined && typeof input.enabled !== "boolean") {
    return "Enabled must be a boolean.";
  }
  if (
    input.categories !== undefined &&
    (!Array.isArray(input.categories) ||
      input.categories.length === 0 ||
      input.categories.length > categories.size ||
      new Set(input.categories).size !== input.categories.length ||
      input.categories.some((category) => !categories.has(category)))
  ) {
    return "Select one or more supported categories.";
  }
  if (
    input.permittedContentScope !== undefined &&
    !contentScopes.has(input.permittedContentScope)
  ) {
    return "Select a supported content scope.";
  }
  if (
    input.pollingIntervalMinutes !== undefined &&
    (!Number.isInteger(input.pollingIntervalMinutes) ||
      input.pollingIntervalMinutes < 60 ||
      input.pollingIntervalMinutes > 10080)
  ) {
    return "Polling interval must be between 60 and 10080 minutes.";
  }
  if (
    input.maxItemsPerPoll !== undefined &&
    (!Number.isInteger(input.maxItemsPerPoll) ||
      input.maxItemsPerPoll < 1 ||
      input.maxItemsPerPoll > 250)
  ) {
    return "Maximum items per poll must be between 1 and 250.";
  }
  if (
    input.feedUrl !== undefined &&
    (typeof input.feedUrl !== "string" || input.feedUrl.length > 2048)
  ) {
    return "Feed URL must be a valid HTTP(S) URL.";
  }
  return null;
}

async function validatePublicFeedUrl(feedUrl) {
  const url = validateSourceUrl(feedUrl);
  await resolvePublicAddress(url.hostname);
  return url.toString();
}

function createAdminRouter({
  SourceModel = Source,
  JobModel = Job,
  SettingsModel = AutomationSettings,
  BlogModel = Blog,
  RevisionModel = PostRevision,
  AuditEventModel = AuditEvent,
  UserModel = User,
  NewsItemModel = NewsItem,
  StoryModel = Story,
  verifyFeedUrl = validatePublicFeedUrl,
} = {}) {
  const router = express.Router();
  router.use(requireAuth, requireAdmin);

  router.get("/sources", async (req, res) => {
    const sources = await SourceModel.find({}).sort({ name: 1 });
    return res.json(sources.map(serializeSource));
  });

  router.post("/sources", requireCsrf, async (req, res) => {
    const error = validateSourceInput(req.body);
    if (error) {
      return res.status(400).json({ error });
    }
    let feedUrl;
    try {
      feedUrl = await verifyFeedUrl(req.body.feedUrl);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    const source = new SourceModel({
      name: req.body.name.trim(),
      type: "rss",
      feedUrl,
      enabled: req.body.enabled === undefined ? true : req.body.enabled,
      categories: req.body.categories || ["politics", "ai", "cybersecurity", "markets"],
      permittedContentScope: req.body.permittedContentScope || "summary",
      pollingIntervalMinutes: req.body.pollingIntervalMinutes || 1440,
      maxItemsPerPoll: req.body.maxItemsPerPoll || 100,
    });
    await source.save();
    return res.status(201).json(serializeSource(source));
  });

  router.patch("/sources/:id", requireCsrf, async (req, res) => {
    const error = validateSourceInput(req.body, true);
    if (error) {
      return res.status(400).json({ error });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Source ID is invalid." });
    }
    const source = await SourceModel.findById(req.params.id);
    if (!source) {
      return res.status(404).json({ error: "Source not found." });
    }
    if (
      source.systemKey &&
      Object.keys(req.body).some((field) => ["name", "feedUrl"].includes(field))
    ) {
      return res.status(400).json({
        error: "The name and endpoint of a system-managed source cannot be changed.",
      });
    }

    const updates = { ...req.body };
    if (updates.name !== undefined) {
      updates.name = updates.name.trim();
    }
    if (updates.feedUrl !== undefined) {
      try {
        updates.feedUrl = await verifyFeedUrl(updates.feedUrl);
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
    }
    Object.assign(source, updates);
    await source.save();
    return res.json(serializeSource(source));
  });

  router.post("/sources/:id/run", requireCsrf, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Source ID is invalid." });
    }
    const source = await SourceModel.findById(req.params.id);
    if (!source) {
      return res.status(404).json({ error: "Source not found." });
    }
    if (!source.enabled) {
      return res.status(409).json({ error: "Enable this source before running it." });
    }
    const activeJob = await JobModel.exists({
      entityId: source._id,
      type: "ingest-source",
      status: { $in: ["queued", "running"] },
    });
    if (activeJob) {
      return res.status(409).json({ error: "An ingestion run for this source is already queued or running." });
    }
    const job = await enqueueManualSourceJob({
      JobModel,
      sourceId: source._id,
    });
    return res.status(202).json({ jobId: job._id, status: job.status });
  });

  router.get("/jobs", async (req, res) => {
    const allowedStatuses = new Set(["queued", "running", "succeeded", "failed", "quota-blocked", "expired"]);
    const allowedTypes = new Set(["ingest-source", "generate-post"]);
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const type = typeof req.query.type === "string" ? req.query.type : "";
    if (status && !allowedStatuses.has(status)) {
      return res.status(400).json({ error: "Unsupported job status." });
    }
    if (type && !allowedTypes.has(type)) {
      return res.status(400).json({ error: "Unsupported job type." });
    }
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const filter = {
      ...(status ? { status } : {}),
      ...(type ? { type } : {}),
    };
    const [jobs, total] = await Promise.all([
      JobModel.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      JobModel.countDocuments(filter),
    ]);
    const sourceIds = jobs.filter((job) => job.type === "ingest-source" && job.entityId).map((job) => job.entityId);
    const storyIds = jobs.filter((job) => job.type === "generate-post" && job.entityId).map((job) => job.entityId);
    const [sourcesList, storiesList] = await Promise.all([
      sourceIds.length ? SourceModel.find({ _id: { $in: sourceIds } }) : [],
      storyIds.length ? StoryModel.find({ _id: { $in: storyIds } }) : [],
    ]);
    const sourceNames = new Map(sourcesList.map((s) => [s._id.toString(), s.name]));
    const storyTopics = new Map(storiesList.map((s) => [s._id.toString(), s.normalizedTopic]));
    return res.json({
      jobs: jobs.map((job) => {
        const entityId = job.entityId ? job.entityId.toString() : null;
        const targetName = job.type === "ingest-source"
          ? sourceNames.get(entityId) || ""
          : storyTopics.get(entityId) || "";
        return {
          id: job._id.toString(),
          type: job.type,
          stage: job.stage || (job.type === "ingest-source" ? "fetch" : "publish"),
          entityId,
          targetName,
          status: job.status,
          attemptCount: job.attemptCount,
          maxAttempts: job.maxAttempts,
          totalAttemptCount: job.totalAttemptCount || job.attemptCount,
          manualRetryCount: job.manualRetryCount || 0,
          runAt: job.runAt,
          finishedAt: job.finishedAt,
          lastError: job.lastError,
        };
      }),
      page,
      pages: Math.ceil(total / limit),
      total,
    });
  });

  router.get("/metrics", async (req, res) => {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [freshItems, candidateStories, ambiguousStories, publishedAutomated, failedJobs, quotaBlockedJobs, providerThrottles, validationFailures, totalJobs, stalledJobs, repeatedSourceFailures, settings] = await Promise.all([
      NewsItemModel.countDocuments({ publishedAt: { $gte: since, $lte: new Date() } }),
      StoryModel.countDocuments({ selectionStatus: "candidate", freshnessAt: { $gte: since } }),
      StoryModel.countDocuments({ selectionStatus: "ambiguous", freshnessAt: { $gte: since } }),
      BlogModel.countDocuments({ origin: "automated", status: "published", publishedAt: { $gte: since } }),
      JobModel.countDocuments({ status: { $in: ["failed", "quota-blocked"] }, updatedAt: { $gte: since } }),
      JobModel.countDocuments({ status: "quota-blocked", updatedAt: { $gte: since } }),
      AuditEventModel.countDocuments({ action: "automated.post.provider_retryable", "state.status": 429, createdAt: { $gte: since } }),
      AuditEventModel.countDocuments({ action: "automated.post.validation_failed", createdAt: { $gte: since } }),
      JobModel.countDocuments({ createdAt: { $gte: since } }),
      JobModel.countDocuments({ status: "running", leaseExpiresAt: { $lte: new Date() } }),
      SourceModel.countDocuments({ enabled: true, consecutiveFetchFailures: { $gte: 3 } }),
      SettingsModel.findOne({ _id: "global" }),
    ]);
    const workerHeartbeatAt = settings?.workerHeartbeatAt || null;
    const workerHeartbeatStale = !workerHeartbeatAt || Date.now() - new Date(workerHeartbeatAt).getTime() > 60_000;
    return res.json({
      windowHours: 24,
      freshItems,
      candidateStories,
      ambiguousStories,
      publishedAutomated,
      failedJobs,
      quotaBlockedJobs,
      providerThrottles,
      validationFailures,
      totalJobs,
      stalledJobs,
      repeatedSourceFailures,
      workerHeartbeatAt,
      workerHeartbeatStale,
      measuredAt: new Date(),
    });
  });

  router.post("/jobs/:id/retry", requireCsrf, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Job ID is invalid." });
    }
    const previous = await JobModel.findById(req.params.id);
    if (!previous) {
      return res.status(404).json({ error: "Job not found." });
    }
    if (!["failed", "quota-blocked"].includes(previous.status)) {
      return res.status(409).json({ error: "Only terminal failures and quota-blocked jobs can be retried. Expired stories cannot be republished automatically." });
    }
    const job = await JobModel.findOneAndUpdate(
      { _id: req.params.id, status: { $in: ["failed", "quota-blocked"] } },
      {
        $set: {
          status: "queued", attemptCount: 0, runAt: new Date(), leaseExpiresAt: null,
          lockedBy: "", finishedAt: null, lastError: "",
        },
        $inc: { manualRetryCount: 1 },
      },
      { new: true }
    );
    if (!job) return res.status(409).json({ error: "This job was already retried or changed state." });
    await AuditEventModel.create({
      actor: req.user._id.toString(), action: "job.manual_retry",
      targetType: "job", targetId: job._id.toString(),
      state: { previousStatus: previous.status, status: job.status, previousAttempts: previous.attemptCount },
    });
    return res.status(202).json({ jobId: job._id, status: job.status, manualRetryCount: job.manualRetryCount });
  });

  router.post("/jobs/retry-all", requireCsrf, async (req, res) => {
    const result = await JobModel.updateMany(
      { status: { $in: ["failed", "quota-blocked"] } },
      {
        $set: {
          status: "queued", attemptCount: 0, runAt: new Date(), leaseExpiresAt: null,
          lockedBy: "", finishedAt: null, lastError: "",
        },
        $inc: { manualRetryCount: 1 },
      }
    );
    await AuditEventModel.create({
      actor: req.user._id.toString(), action: "jobs.manual_retry_all",
      targetType: "jobs", targetId: "all",
      state: { previousStatus: ["failed", "quota-blocked"], status: "queued", modifiedCount: result.modifiedCount },
    });
    return res.status(202).json({
      message: `${result.modifiedCount} job(s) queued for retry.`,
      modifiedCount: result.modifiedCount,
    });
  });

  router.get("/automation", async (req, res) => {
    const settings = await SettingsModel.findOneAndUpdate(
      { _id: "global" },
      { $setOnInsert: { enabled: false, dailyRunTimeUtc: "09:00" } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    const next = nextScheduledRun(settings);
    return res.json({
      enabled: settings.enabled,
      dailyRunTimeUtc: settings.dailyRunTimeUtc,
      updatedAt: settings.updatedAt,
      nextRunUtc: next.nextUtc,
      nextRunPkt: next.nextPkt,
    });
  });

  router.patch("/automation", requireCsrf, async (req, res) => {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ error: "Provide automation settings." });
    }
    const allowed = new Set(["enabled", "dailyRunTimeUtc"]);
    if (Object.keys(req.body).some((field) => !allowed.has(field))) {
      return res.status(400).json({ error: "One or more automation settings are not editable." });
    }
    if (req.body.enabled !== undefined && typeof req.body.enabled !== "boolean") {
      return res.status(400).json({ error: "Enabled must be a boolean." });
    }
    if (
      req.body.dailyRunTimeUtc !== undefined &&
      (typeof req.body.dailyRunTimeUtc !== "string" ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(req.body.dailyRunTimeUtc))
    ) {
      return res.status(400).json({ error: "Time must use 24-hour HH:mm format." });
    }
    const settings = await SettingsModel.findOneAndUpdate(
      { _id: "global" },
      { $set: { ...req.body, updatedBy: req.user._id.toString() } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    await AuditEventModel.create({
      actor: req.user._id.toString(),
      action: req.body.enabled === undefined ? "automation.schedule.updated" : "automation.enabled.changed",
      targetType: "automation",
      targetId: "global",
      state: req.body,
    });
    const next = nextScheduledRun(settings);
    return res.json({
      enabled: settings.enabled,
      dailyRunTimeUtc: settings.dailyRunTimeUtc,
      updatedAt: settings.updatedAt,
      nextRunUtc: next.nextUtc,
      nextRunPkt: next.nextPkt,
    });
  });

  router.get("/automation/next-run", async (req, res) => {
    const settings = await SettingsModel.findOne({ _id: "global" });
    if (!settings) {
      return res.status(404).json({ error: "Automation settings not found." });
    }
    const next = nextScheduledRun(settings);
    return res.json({
      enabled: settings.enabled,
      dailyRunTimeUtc: settings.dailyRunTimeUtc,
      nextRunUtc: next.nextUtc,
      nextRunPkt: next.nextPkt,
    });
  });

  router.post("/automation/run-now", requireCsrf, async (req, res) => {
    const settings = await SettingsModel.findOne({ _id: "global" });
    if (!settings || !settings.enabled) {
      return res.status(409).json({
        error: "Automation is paused. Enable automatic publishing before running the pipeline.",
      });
    }
    const now = new Date();
    const sourceJobs = await enqueueDueSourceJobs({
      SourceModel,
      JobModel,
      SettingsModel,
      now,
      forceReschedule: true,
    });
    const candidateJobs = await enqueueCandidateStoryJobs({
      JobModel,
      StoryModel,
      SettingsModel,
      now,
      forceRun: true,
    });
    await AuditEventModel.create({
      actor: req.user._id.toString(),
      action: "automation.run-now",
      targetType: "automation",
      targetId: "global",
      state: { sourceJobsEnqueued: sourceJobs, candidateJobsEnqueued: candidateJobs },
    });
    return res.json({
      message: "Pipeline triggered manually.",
      sourceJobsEnqueued: sourceJobs,
      candidateJobsEnqueued: candidateJobs,
      triggeredAt: now,
    });
  });

  router.get("/posts", async (req, res) => {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const origin = typeof req.query.origin === "string" ? req.query.origin : "";
    const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const allowedStatuses = new Set(["draft", "published", "archived"]);
    const allowedOrigins = new Set(["writer", "automated"]);
    if (status && !allowedStatuses.has(status)) {
      return res.status(400).json({ error: "Unsupported post status." });
    }
    if (origin && !allowedOrigins.has(origin)) {
      return res.status(400).json({ error: "Unsupported post origin." });
    }
    const filter = {
      ...(status ? { status } : {}),
      ...(origin ? { origin } : {}),
      ...(search ? { $or: [
        { title: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
        { "publishedContent.title": { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
      ] } : {}),
    };
    const [posts, total] = await Promise.all([
      BlogModel.find(filter).sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit),
      BlogModel.countDocuments(filter),
    ]);
    const serializedPosts = await Promise.all(posts.map(async (post) => {
      const revisionId = post.draftRevisionId || post.publishedRevisionId;
      const revision = revisionId ? await RevisionModel.findById(revisionId) : null;
      const metadata = revision?.modelMetadata || {};
      return {
        id: post._id.toString(),
        slug: post.slug,
        title: post.publishedContent?.title || post.title,
        status: post.status,
        origin: post.origin || "writer",
        category: post.category,
        author: post.author,
        publishedAt: post.publishedAt,
        updatedAt: post.updatedAt,
        validationResult: post.validationResult,
        modelMetadata: post.origin === "automated" ? metadata : null,
      };
    }));
    return res.json({
      posts: serializedPosts,
      page,
      pages: Math.ceil(total / limit),
      total,
    });
  });

  router.get("/posts/:id", async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Post ID is invalid." });
    }
    const post = await BlogModel.findById(req.params.id);
    if (!post) return res.status(404).json({ error: "Post not found." });
    const revisionId = post.draftRevisionId || post.publishedRevisionId;
    const revision = revisionId ? await RevisionModel.findById(revisionId) : null;
    const content = revision || post.publishedContent || post;
    const sourceIds = revision?.sourceIds || [];
    const items = sourceIds.length ? await NewsItemModel.find({ _id: { $in: sourceIds } }) : [];
    return res.json({
      id: post._id.toString(), slug: post.slug, status: post.status,
      origin: post.origin || "writer", author: post.author,
      title: content.title || "", excerpt: content.excerpt || "", body: content.body || "",
      category: content.category || "uncategorized", tags: content.tags || [], cover: content.cover || "",
      updatedAt: post.updatedAt, validationResult: post.validationResult,
      modelMetadata: revision?.modelMetadata || {},
      sources: items.map((item) => ({ id: item._id.toString(), headline: item.headline, publisher: item.publisher, url: item.sourceUrl, publishedAt: item.publishedAt })),
    });
  });

  router.patch("/posts/:id", requireCsrf, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Post ID is invalid." });
    }
    const post = await BlogModel.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ error: "Post not found." });
    }
    const allowed = new Set(["title", "excerpt", "body", "category", "tags", "cover"]);
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ error: "Provide post content." });
    }
    if (Object.keys(req.body).some((field) => !allowed.has(field))) {
      return res.status(400).json({ error: "One or more post fields are not editable." });
    }
    for (const field of ["title", "excerpt", "body", "category", "cover"]) {
      if (req.body[field] !== undefined && typeof req.body[field] !== "string") {
        return res.status(400).json({ error: `${field} must be a string.` });
      }
    }
    if (
      (req.body.title?.length || 0) > 180 || (req.body.excerpt?.length || 0) > 400 ||
      (req.body.body?.length || 0) > 50000 || (req.body.category?.length || 0) > 60 ||
      (req.body.cover?.length || 0) > 2048
    ) return res.status(400).json({ error: "One or more post fields exceed the allowed length." });
    if (req.body.cover) {
      try {
        if (new URL(req.body.cover).protocol !== "https:") throw new Error();
      } catch {
        return res.status(400).json({ error: "Cover image must be an HTTPS URL." });
      }
    }
    if (req.body.tags !== undefined && (!Array.isArray(req.body.tags) || req.body.tags.length > 10)) {
      return res.status(400).json({ error: "Tags must be an array of at most 10 values." });
    }
    const edited = await withMongoTransaction(BlogModel, async (session) => {
      const current = await queryInSession(BlogModel.findById(req.params.id), session);
      if (!current) return null;
      const content = current.status === "published" ? (current.publishedContent || current) : current;
      const updates = {};
      for (const field of ["title", "excerpt", "body", "category", "cover"]) {
        if (req.body[field] !== undefined) updates[field] = req.body[field].trim();
      }
      if (req.body.tags !== undefined) {
        updates.tags = req.body.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 10);
      }
      Object.assign(content, updates);
      if (current.status === "published") {
        Object.assign(current, updates);
        if (current.publishedContent) {
          Object.assign(current.publishedContent, updates);
        }
      } else {
        Object.assign(current, updates);
      }
      current.revisionCounter = (current.revisionCounter || 0) + 1;
      const priorRevisionId = current.draftRevisionId || current.publishedRevisionId;
      const priorRevision = priorRevisionId
        ? await queryInSession(RevisionModel.findById(priorRevisionId), session)
        : null;
      const revision = new RevisionModel({
        postId: current._id.toString(), version: current.revisionCounter,
        title: content.title, excerpt: content.excerpt, body: content.body,
        category: content.category, tags: content.tags, cover: content.cover,
        sourceIds: priorRevision?.sourceIds || [],
        modelMetadata: priorRevision?.modelMetadata || {},
        createdBy: req.user._id.toString(), status: current.status === "published" ? "published" : "draft",
      });
      await revision.save(session ? { session } : undefined);
      if (current.status === "published") {
        current.publishedRevisionId = revision._id;
        current.draftRevisionId = null;
      } else current.draftRevisionId = revision._id;
      await current.save(session ? { session } : undefined);
      await createInSession(AuditEventModel, {
        actor: req.user._id.toString(), action: "admin.post.edited",
        targetType: "post", targetId: current._id.toString(), state: updates,
      }, session);
      return { id: current._id.toString(), title: content.title, status: current.status };
    });
    if (!edited) return res.status(404).json({ error: "Post not found." });
    return res.json(edited);
  });

  router.get("/accounts", async (req, res) => {
    const users = await UserModel.find({}).sort({ createdAt: -1 }).limit(100);
    return res.json(users.map((user) => ({
      id: user._id.toString(),
      email: user.email,
      role: user.role,
      active: user.active,
      createdAt: user.createdAt,
    })));
  });

  router.patch("/accounts/:id", requireCsrf, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Account ID is invalid." });
    }
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ error: "Provide account settings." });
    }
    const allowed = new Set(["role", "active"]);
    if (Object.keys(req.body).some((field) => !allowed.has(field))) {
      return res.status(400).json({ error: "One or more account settings are not editable." });
    }
    if (req.body.role !== undefined && !["writer", "admin"].includes(req.body.role)) {
      return res.status(400).json({ error: "Account role must be writer or admin." });
    }
    if (req.body.active !== undefined && typeof req.body.active !== "boolean") {
      return res.status(400).json({ error: "Active must be a boolean." });
    }
    const account = await UserModel.findById(req.params.id);
    if (!account) {
      return res.status(404).json({ error: "Account not found." });
    }
    if (account._id.toString() === req.user._id.toString() && req.body.active === false) {
      return res.status(400).json({ error: "You cannot deactivate your own account." });
    }
    Object.assign(account, req.body);
    await account.save();
    await AuditEventModel.create({
      actor: req.user._id.toString(),
      action: "admin.account.updated",
      targetType: "account",
      targetId: account._id.toString(),
      state: req.body,
    });
    return res.json({
      id: account._id.toString(),
      email: account.email,
      role: account.role,
      active: account.active,
    });
  });

  router.post("/posts/:id/:action", requireCsrf, async (req, res) => {
    if (!["publish", "unpublish", "archive", "restore"].includes(req.params.action)) {
      return res.status(400).json({ error: "Unsupported post action." });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Post ID is invalid." });
    }
    const outcome = await withMongoTransaction(BlogModel, async (session) => {
      const saveOptions = session ? { session } : undefined;
      const post = await queryInSession(BlogModel.findById(req.params.id), session);
      if (!post) return { httpStatus: 404, error: "Post not found." };
      const previousStatus = post.status;
      if (req.params.action === "publish") {
        if (post.status === "archived") {
          return { httpStatus: 409, error: "Restore archived posts as drafts before publishing." };
        }
        if (post.status === "published" && !post.draftRevisionId) {
          return { id: post._id.toString(), status: post.status, unchanged: true };
        }
        const draft = post.draftRevisionId
          ? await queryInSession(RevisionModel.findById(post.draftRevisionId), session)
          : null;
        if (draft && (String(draft.postId) !== post._id.toString() || draft.status !== "draft")) {
          return { httpStatus: 409, error: "The current draft revision is no longer publishable. Reload the post and try again." };
        }
        const content = draft || post.publishedContent || post;
        if (!content.title?.trim() || !content.body?.trim()) {
          return { httpStatus: 400, error: "Add a title and body before publishing." };
        }
        if (draft) {
          post.title = draft.title;
          post.excerpt = draft.excerpt;
          post.body = draft.body;
          post.category = draft.category;
          post.tags = draft.tags;
          post.cover = draft.cover;
          post.publishedContent = {
            title: draft.title, excerpt: draft.excerpt, body: draft.body,
            category: draft.category, tags: draft.tags, cover: draft.cover,
          };
          draft.status = "published";
          await draft.save(saveOptions);
          post.publishedRevisionId = draft._id;
          post.draftRevisionId = null;
        }
        post.status = "published";
        post.publishedAt = post.publishedAt || new Date();
        if (!post.slug) {
          const base = String(post.title || "post")
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 60);
          const suffix = post._id.toString().replace(/[^a-z0-9]/gi, "").slice(-8).toLowerCase();
          post.slug = `${base || "post"}-${suffix}`;
        }
        if (post.origin === "automated" && post.validationResult && post.validationResult !== "passed") {
          post.validationResult = "Approved and published by admin";
        }
        post.publishedContent = post.publishedContent || {
          title: post.title, excerpt: post.excerpt, body: post.body,
          category: post.category, tags: post.tags, cover: post.cover,
        };
        if (!post.publishedRevisionId) {
          post.revisionCounter = (post.revisionCounter || 0) + 1;
          const revision = new RevisionModel({
            postId: post._id.toString(), version: post.revisionCounter,
            title: post.publishedContent.title, excerpt: post.publishedContent.excerpt,
            body: post.publishedContent.body, category: post.publishedContent.category,
            tags: post.publishedContent.tags, cover: post.publishedContent.cover,
            createdBy: req.user._id.toString(), status: "published",
          });
          await revision.save(saveOptions);
          post.publishedRevisionId = revision._id;
        }
      } else if (req.params.action === "unpublish") {
        post.status = "draft";
        post.publishedAt = null;
        if (post.publishedRevisionId) {
          const publishedRevision = await queryInSession(RevisionModel.findById(post.publishedRevisionId), session);
          if (publishedRevision) {
            post.revisionCounter = (post.revisionCounter || 0) + 1;
            const draftRevision = new RevisionModel({
              postId: post._id.toString(), version: post.revisionCounter,
              title: publishedRevision.title, excerpt: publishedRevision.excerpt,
              body: publishedRevision.body, category: publishedRevision.category,
              tags: publishedRevision.tags, cover: publishedRevision.cover,
              sourceIds: publishedRevision.sourceIds, modelMetadata: publishedRevision.modelMetadata,
              createdBy: req.user._id.toString(), status: "draft",
            });
            await draftRevision.save(saveOptions);
            post.draftRevisionId = draftRevision._id;
          }
        }
      } else if (req.params.action === "archive") {
        post.status = "archived";
      } else {
        if (post.status !== "archived") return { httpStatus: 409, error: "Only archived posts can be restored." };
        post.status = "draft";
        if (!post.draftRevisionId) {
          const sourceRevision = post.publishedRevisionId
            ? await queryInSession(RevisionModel.findById(post.publishedRevisionId), session)
            : null;
          post.revisionCounter = (post.revisionCounter || 0) + 1;
          const draftRevision = new RevisionModel({
            postId: post._id.toString(), version: post.revisionCounter,
            title: sourceRevision?.title || post.title,
            excerpt: sourceRevision?.excerpt || post.excerpt,
            body: sourceRevision?.body || post.body,
            category: sourceRevision?.category || post.category,
            tags: sourceRevision?.tags || post.tags,
            cover: sourceRevision?.cover || post.cover,
            sourceIds: sourceRevision?.sourceIds || [],
            modelMetadata: sourceRevision?.modelMetadata || {},
            createdBy: req.user._id.toString(), status: "draft",
          });
          await draftRevision.save(saveOptions);
          post.draftRevisionId = draftRevision._id;
        }
      }
      await post.save(saveOptions);
      await createInSession(AuditEventModel, {
        actor: req.user._id.toString(),
        action: `admin.post.${req.params.action}`,
        targetType: "post", targetId: post._id.toString(),
        state: { previousStatus, status: post.status },
      }, session);
      return { id: post._id.toString(), status: post.status };
    });
    if (outcome.httpStatus) return res.status(outcome.httpStatus).json({ error: outcome.error });
    return res.json(outcome);
  });

  // Health check for Gemini API keys (multi-key rotation status)
  router.get("/gemini-keys-health", requireAuth, requireAdmin, getGeminiKeysHealthHandler);

  router.get("/audit", async (req, res) => {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const [events, total] = await Promise.all([
      AuditEventModel.find({}).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      AuditEventModel.countDocuments({}),
    ]);
    const actorIds = Array.from(new Set(
      events.map((event) => event.actor).filter((actor) => actor && actor !== "system")
    ));
    const actors = actorIds.length && typeof UserModel.find === "function"
      ? await UserModel.find({ _id: { $in: actorIds } })
      : [];
    const actorEmails = new Map(actors.map((u) => [u._id.toString(), u.email]));
    return res.json({
      events: events.map((event) => ({
        id: event._id.toString(),
        actor: event.actor === "system" ? "system" : actorEmails.get(event.actor) || event.actor,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        state: event.state,
        createdAt: event.createdAt,
      })),
      page,
      pages: Math.ceil(total / limit),
      total,
    });
  });

  return router;
}

module.exports = createAdminRouter;
