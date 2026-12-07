const mongoose = require("mongoose");
const { generateDraft } = require("./generator");
const { validateDraft } = require("./validator");
const { withMongoTransaction, createInSession, queryInSession } = require("../db/transaction");

function slugify(value, id) {
  const base = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  const suffix = id.replace(/[^a-z0-9]/gi, "").slice(-8).toLowerCase();
  return `${base || "post"}-${suffix}`;
}

function hasSufficientSourceMaterial(items) {
  const sourceWords = new Set();
  for (const item of items) {
    for (const word of String(item.excerpt || "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []) {
      sourceWords.add(word);
    }
  }
  return sourceWords.size >= 25;
}

async function publishAutomatedStory({
  story,
  NewsItemModel,
  StoryModel,
  BlogModel,
  RevisionModel,
  AuditEventModel,
  SettingsModel,
  generator = generateDraft,
  now = new Date(),
  providerConfig,
}) {
  const settings = await SettingsModel.findOneAndUpdate(
    { _id: "global" },
    { $setOnInsert: { enabled: false, dailyRunTimeUtc: "09:00" } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  if (!settings.enabled) {
    const error = new Error("Automatic publishing is paused.");
    error.stage = "select";
    throw error;
  }
  if (story.selectionStatus === "ineligible") {
    const error = new Error(story.deduplicationReason || "This story failed automated validation and remains private for review.");
    error.permanent = true;
    error.stage = "select";
    throw error;
  }
  const existing = await BlogModel.findOne({ storyId: story._id });
  if (existing) {
    return { status: "duplicate", postId: existing._id };
  }

  const items = await NewsItemModel.find({
    _id: { $in: story.newsItemIds },
  });
  const freshItems = items.filter(
    (item) =>
      item.publishedAt.getTime() >= now.getTime() - 24 * 60 * 60 * 1000 &&
      item.publishedAt.getTime() <= now.getTime()
  );
  if (!freshItems.length) {
    await StoryModel.updateOne(
      { _id: story._id },
      { $set: { selectionStatus: "ineligible", deduplicationReason: "Story aged out of the freshness window." } }
    );
    const error = new Error("Story aged out of the 24-hour freshness window.");
    error.expired = true;
    error.stage = "select";
    throw error;
  }
  if (!hasSufficientSourceMaterial(freshItems)) {
    const reason = "Source material is too thin for safe drafting; generation was skipped.";
    await StoryModel.updateOne(
      { _id: story._id },
      { $set: { selectionStatus: "ineligible", deduplicationReason: reason } }
    );
    await AuditEventModel.create({
      actor: "system",
      action: "automated.post.source_insufficient",
      targetType: "story",
      targetId: story._id.toString(),
      state: { reason, category: story.category },
    });
    const error = new Error(reason);
    error.permanent = true;
    error.stage = "select";
    throw error;
  }
  if (story.selectionStatus === "ambiguous") {
    const error = new Error("Ambiguous story matches cannot be auto-published.");
    error.stage = "select";
    throw error;
  }

  let generated;
  try {
    generated = await generator({ story, items: freshItems, providerConfig });
  } catch (error) {
    error.stage = error.stage || "draft";
    await AuditEventModel.create({
      actor: "system",
      action: error.retryable
        ? "automated.post.provider_retryable"
        : "automated.post.provider_failed",
      targetType: "story",
      targetId: story._id.toString(),
      state: {
        reason: String(error.message || error).slice(0, 1000),
        status: error.status || null,
      },
    });
    throw error;
  }
  const validationError = validateDraft(generated.draft, story, freshItems, now);
  if (validationError) {
    await StoryModel.updateOne(
      { _id: story._id },
      { $set: { selectionStatus: "ineligible", deduplicationReason: validationError } }
    );
    await AuditEventModel.create({
      actor: "system",
      action: "automated.post.validation_failed",
      targetType: "story",
      targetId: story._id.toString(),
      state: { reason: validationError, category: story.category },
    });
    const rejected = generated.draft && typeof generated.draft === "object" ? generated.draft : {};
    const privateContent = {
      title: typeof rejected.title === "string" ? rejected.title.trim().slice(0, 180) : String(story.normalizedTopic || "Untitled generated draft").slice(0, 180),
      excerpt: typeof rejected.excerpt === "string" ? rejected.excerpt.trim().slice(0, 400) : "",
      body: typeof rejected.body === "string" ? rejected.body.trim().slice(0, 50000) : "",
      category: typeof rejected.category === "string" ? rejected.category.trim().slice(0, 60) : story.category,
      tags: Array.isArray(rejected.tags) ? rejected.tags.filter((tag) => typeof tag === "string").map((tag) => tag.trim()).filter(Boolean).slice(0, 10) : [],
      cover: "",
    };
    const privatePost = new BlogModel({
      _id: new mongoose.Types.ObjectId().toString(),
      ...privateContent,
      author: "DojoNews AI",
      authorId: null,
      slug: slugify(privateContent.title || String(story.normalizedTopic || "Untitled generated draft"), story._id.toString()),
      status: "draft",
      storyId: story._id,
      sourceIds: freshItems.map((item) => item.sourceId),
      origin: "automated",
      validationResult: validationError,
      revisionCounter: 1,
    });
    await privatePost.save();
    const privateRevision = new RevisionModel({
      postId: privatePost._id.toString(),
      version: 1,
      ...privateContent,
      createdBy: "system",
      status: "draft",
      sourceIds: freshItems.map((item) => item._id),
      modelMetadata: {
        provider: generated.provider || "unknown",
        model: generated.model || "unknown",
        promptVersion: generated.promptVersion || "unknown",
        usage: generated.usage || null,
        validatedAt: now,
        validationError,
      },
    });
    await privateRevision.save();
    privatePost.draftRevisionId = privateRevision._id;
    await privatePost.save();
    const error = new Error(`Draft validation failed: ${validationError}`);
    error.permanent = true;
    error.stage = "validate";
    throw error;
  }

  const draft = generated.draft;
  const postId = new mongoose.Types.ObjectId().toString();
  const post = new BlogModel({
    _id: postId,
    title: draft.title.trim(),
    excerpt: draft.excerpt.trim(),
    body: draft.body.trim(),
    category: draft.category,
    tags: draft.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 10),
    author: "DojoNews AI",
    authorId: null,
    slug: slugify(draft.title, postId),
    status: "draft",
    storyId: story._id,
    sourceIds: freshItems.map((item) => item.sourceId),
    origin: "automated",
    validationResult: "passed",
  });

  let savedPost;
  let publishStatus;
  try {
    const outcome = await withMongoTransaction(BlogModel, async (session) => {
      // Use wall-clock time in production so a slow generation cannot publish a
      // story that aged out after the worker picked up the job. Tests and local
      // runs keep the caller-supplied clock deterministic.
      const publicationTime = process.env.NODE_ENV === "production" ? new Date() : now;
      const latestItemsQuery = NewsItemModel.find({
        _id: { $in: freshItems.map((item) => item._id) },
      });
      const latestItems = await queryInSession(latestItemsQuery, session);
      const stillFreshItems = latestItems.filter((item) => {
        const publishedAt = new Date(item.publishedAt).getTime();
        return Number.isFinite(publishedAt) &&
          publishedAt >= publicationTime.getTime() - 24 * 60 * 60 * 1000 &&
          publishedAt <= publicationTime.getTime();
      });
      if (!stillFreshItems.length) {
        const error = new Error("Story aged out before publication.");
        error.expired = true;
        error.stage = "publish";
        throw error;
      }
      const citedFreshItems = draft.sourceItemIds
        .map((id) => stillFreshItems.find((item) => item._id.toString() === id))
        .filter(Boolean);
      if (!citedFreshItems.length) {
        const error = new Error("All cited source items aged out before publication.");
        error.expired = true;
        error.stage = "publish";
        throw error;
      }

      const saveOptions = session ? { session } : undefined;
      savedPost = await post.save(saveOptions);

      const revision = new RevisionModel({
        postId: savedPost._id.toString(),
        version: 1,
        title: draft.title.trim(),
        excerpt: draft.excerpt.trim(),
        body: draft.body.trim(),
        category: draft.category,
        tags: draft.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 10),
        cover: "",
        createdBy: "system",
        status: "published",
        sourceIds: citedFreshItems.map((item) => item._id),
        modelMetadata: {
          provider: generated.provider,
          model: generated.model,
          promptVersion: generated.promptVersion || "unknown",
          usage: generated.usage || null,
          generatedAt: now,
          validatedAt: now,
        },
      });
      await revision.save(saveOptions);

      const publishSettings = await SettingsModel.findOneAndUpdate(
        { _id: "global" },
        { $setOnInsert: { enabled: false, dailyRunTimeUtc: "09:00" } },
        { upsert: true, new: true, setDefaultsOnInsert: true, ...(session ? { session } : {}) }
      );
      if (!publishSettings.enabled) {
        revision.status = "draft";
        await revision.save(saveOptions);
        savedPost.draftRevisionId = revision._id;
        savedPost.revisionCounter = 1;
        savedPost.validationResult = "Validated; automatic publishing paused before publication.";
        await savedPost.save(saveOptions);
        return { status: "paused", postId: savedPost._id };
      }

      savedPost.status = "published";
      savedPost.publishedRevisionId = revision._id;
      savedPost.publishedContent = {
        title: revision.title,
        excerpt: revision.excerpt,
        body: revision.body,
        category: revision.category,
        tags: revision.tags,
        cover: revision.cover,
      };
      savedPost.publishedAt = publicationTime;
      savedPost.revisionCounter = 1;
      await savedPost.save(saveOptions);

      await StoryModel.updateOne(
        { _id: story._id },
        { $set: { selectionStatus: "duplicate", deduplicationReason: "An automated post was published for this story." } },
        session ? { session } : undefined
      );
      await createInSession(AuditEventModel, {
        actor: "system",
        action: "automated.post.published",
        targetType: "post",
        targetId: savedPost._id.toString(),
        state: { storyId: story._id.toString(), category: story.category },
      }, session);
      return { status: "published", postId: savedPost._id };
    }, { required: process.env.NODE_ENV === "production" });
    publishStatus = outcome.status;
  } catch (error) {
    if (error.code === 11000) {
      const duplicate = await BlogModel.findOne({ storyId: story._id });
      if (duplicate) {
        return { status: "duplicate", postId: duplicate._id };
      }
    }
    throw error;
  }
  return { status: publishStatus, postId: savedPost._id };
}

module.exports = { publishAutomatedStory, slugify };
