const mongoose = require("mongoose");
const { generateDraft } = require("./generator");
const { validateDraft } = require("./validator");
const { withMongoTransaction, createInSession } = require("../db/transaction");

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
    { $setOnInsert: { enabled: true, dailyRunTimeUtc: "09:00" } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  if (!settings.enabled) {
    throw new Error("Automatic publishing is paused.");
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
    throw new Error("Story aged out of the 24-hour freshness window.");
  }
  if (story.selectionStatus === "ambiguous") {
    throw new Error("Ambiguous story matches cannot be auto-published.");
  }

  let generated;
  try {
    generated = await generator({ story, items: freshItems, providerConfig });
  } catch (error) {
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
    throw new Error(`Draft validation failed: ${validationError}`);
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
        sourceIds: draft.sourceItemIds.map((id) => {
          const item = freshItems.find((candidate) => candidate._id.toString() === id);
          return item._id;
        }),
        modelMetadata: {
          provider: generated.provider,
          model: generated.model,
          promptVersion: generated.promptVersion || "unknown",
          usage: generated.usage || null,
          validatedAt: now,
        },
      });
      await revision.save(saveOptions);

      const publishSettings = await SettingsModel.findOneAndUpdate(
        { _id: "global" },
        { $setOnInsert: { enabled: true, dailyRunTimeUtc: "09:00" } },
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
      savedPost.publishedAt = now;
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
    });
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
