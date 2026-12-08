const express = require("express");
const crypto = require("node:crypto");
const Blog = require("../models/Blog");
const PostRevision = require("../models/PostRevision");
const NewsItem = require("../models/NewsItem");
const Story = require("../models/Story");
const { requireAuth, requireCsrf } = require("../auth");
const { withMongoTransaction, queryInSession } = require("../db/transaction");

const publicStatusFilter = {
  $or: [{ status: "published" }, { status: { $exists: false } }],
};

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

function excerptFromBody(body) {
  return body.trim().replace(/\s+/g, " ").slice(0, 240);
}

function contentFromPost(post) {
  const content = post.publishedContent || post;
  return {
    title: content.title || "",
    excerpt: content.excerpt || excerptFromBody(content.body || ""),
    body: content.body || "",
    category: content.category || "uncategorized",
    tags: content.tags || [],
    cover: content.cover || "",
  };
}

function serializePublicPost(post, sources = []) {
  const content = contentFromPost(post);
  const metadata = post._publishedModelMetadata || {};
  return {
    id: post._id.toString(),
    slug: post.slug || slugify(content.title, post._id.toString()),
    title: content.title,
    excerpt: content.excerpt,
    body: content.body,
    category: content.category,
    tags: content.tags,
    cover: content.cover,
    author: post.author,
    origin: post.origin || "writer",
    aiGenerated: (post.origin || "writer") === "automated",
    modelMetadata: (post.origin || "writer") === "automated"
      ? {
          provider: metadata.provider || "",
          model: metadata.model || "",
        }
      : null,
    sources,
    publishedAt: post.publishedAt || post.createdAt || null,
    updatedAt: post.updatedAt || null,
  };
}

function serializeWriterPost(post, revision) {
  const content = revision || post.publishedContent || post;
  return {
    id: post._id.toString(),
    slug: post.slug || slugify(post.title || "", post._id.toString()),
    status: post.status || "published",
    title: content.title || "",
    excerpt: content.excerpt || excerptFromBody(content.body || ""),
    body: content.body || "",
    category: content.category || "uncategorized",
    tags: content.tags || [],
    cover: content.cover || "",
    author: post.author,
    publishedAt: post.publishedAt || null,
    updatedAt: post.updatedAt || null,
  };
}

function normalizeContent(input, base = {}) {
  const content = {
    title: base.title || "",
    excerpt: base.excerpt || "",
    body: base.body || "",
    category: base.category || "politics",
    tags: Array.isArray(base.tags) ? base.tags : [],
    cover: base.cover || "",
  };
  const source =
    input && typeof input.toObject === "function"
      ? input.toObject()
      : input && typeof input === "object"
        ? input
        : {};
  const stringFields = ["title", "excerpt", "body", "category", "cover"];

  for (const field of stringFields) {
    if (Object.prototype.hasOwnProperty.call(source, field)) {
      if (typeof source[field] !== "string") {
        return null;
      }
      content[field] = source[field].trim();
    }
  }

  if (Object.prototype.hasOwnProperty.call(source, "tags")) {
    if (
      !Array.isArray(source.tags) ||
      source.tags.length > 10 ||
      source.tags.some((tag) => typeof tag !== "string")
    ) {
      return null;
    }
    content.tags = source.tags.map((tag) => tag.trim()).filter(Boolean).slice(0, 10);
  }

  if (
    (content.title || "").length > 180 ||
    (content.excerpt || "").length > 400 ||
    (content.body || "").length > 50000 ||
    (content.category || "").length > 60 ||
    (content.cover || "").length > 2048
  ) {
    return null;
  }

  if (content.cover) {
    try {
      const coverUrl = new URL(content.cover);
      if (coverUrl.protocol !== "https:") {
        return null;
      }
    } catch {
      return null;
    }
  }

  return {
    title: content.title || "",
    excerpt: content.excerpt || "",
    body: content.body || "",
    category: content.category || "politics",
    tags: content.tags || [],
    cover: content.cover || "",
  };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function createPostsRouter({
  BlogModel = Blog,
  RevisionModel = PostRevision,
  NewsItemModel = NewsItem,
  StoryModel = Story,
} = {}) {
  const router = express.Router();

  router.post(
    "/dashboard/uploads/cover",
    requireAuth,
    requireCsrf,
    express.raw({ type: "application/octet-stream", limit: "5mb" }),
    async (req, res) => {
      const image = req.body;
      if (!Buffer.isBuffer(image) || image.length === 0 || image.length > 5 * 1024 * 1024) {
        return res.status(400).json({ error: "Choose an image smaller than 5 MB." });
      }
      let format;
      if (image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) format = "png";
      else if (image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff) format = "jpeg";
      else if (image.toString("ascii", 0, 4) === "RIFF" && image.toString("ascii", 8, 12) === "WEBP") format = "webp";
      else if (image.toString("ascii", 0, 6) === "GIF87a" || image.toString("ascii", 0, 6) === "GIF89a") format = "gif";
      if (!format) return res.status(400).json({ error: "Upload a valid PNG, JPEG, WebP, or GIF image." });

      const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
      const apiKey = process.env.CLOUDINARY_API_KEY;
      const apiSecret = process.env.CLOUDINARY_API_SECRET;
      if (!cloudName || !apiKey || !apiSecret) {
        return res.status(503).json({ error: "Cover image uploads are not configured." });
      }
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signature = crypto.createHash("sha1").update(`timestamp=${timestamp}${apiSecret}`).digest("hex");
      const form = new FormData();
      form.append("file", new Blob([image], { type: `image/${format}` }), `cover.${format}`);
      form.append("api_key", apiKey);
      form.append("timestamp", timestamp);
      form.append("signature", signature);
      const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!response.ok || !result.secure_url) {
        console.error("Cover upload failed:", response.status);
        return res.status(502).json({ error: "The cover image could not be uploaded. Try again." });
      }
      return res.status(201).json({ url: result.secure_url });
    }
  );

  router.get("/categories", async (req, res) => {
    const categories = await BlogModel.distinct("category", publicStatusFilter);
    return res.json(categories.filter(Boolean).sort());
  });

  router.get("/news", async (req, res) => {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 12));
    const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
    const allowedCategories = new Set(["politics", "ai", "cybersecurity", "markets"]);
    if (category && !allowedCategories.has(category)) {
      return res.status(400).json({ error: "Choose a supported news category." });
    }

    const now = new Date();
    const query = {
      publishedAt: { $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000), $lte: now },
      ...(category ? { category } : {}),
    };
    const [items, total] = await Promise.all([
      NewsItemModel.find(query).sort({ publishedAt: -1, _id: 1 })
        .skip((page - 1) * limit).limit(limit),
      NewsItemModel.countDocuments(query),
    ]);
    const storyIds = items.map((item) => item.storyId).filter(Boolean);
    const stories = storyIds.length
      ? await StoryModel.find({ _id: { $in: storyIds } }).select("selectionStatus")
      : [];
    const storyStatus = new Map(stories.map((story) => [story._id.toString(), story.selectionStatus]));
    return res.json({
      articles: items.map((item) => ({
        id: item._id.toString(),
        title: item.headline,
        description: item.excerpt,
        imageUrl: null,
        source: item.publisher,
        publishedAt: item.publishedAt,
        category: item.category,
        link: item.sourceUrl,
        selectionStatus: item.storyId ? storyStatus.get(item.storyId.toString()) || "candidate" : "candidate",
      })),
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    });
  });

  async function sourceLinksForPost(post) {
    if (!post.publishedRevisionId) {
      return [];
    }
    const revision = await RevisionModel.findById(post.publishedRevisionId);
    if (!revision || !revision.sourceIds?.length) {
      return [];
    }
    const items = await NewsItemModel.find({
      _id: { $in: revision.sourceIds },
    });
    return items.map((item) => ({
      id: item._id.toString(),
      headline: item.headline,
      publisher: item.publisher,
      url: item.sourceUrl,
      publishedAt: item.publishedAt,
    }));
  }

  async function attachPublishedMetadata(post) {
    if ((post.origin || "writer") !== "automated" || !post.publishedRevisionId) {
      return post;
    }
    const revision = await RevisionModel.findById(post.publishedRevisionId);
    return Object.assign(Object.create(Object.getPrototypeOf(post)), post.toObject ? post.toObject() : post, {
      _publishedModelMetadata: revision?.modelMetadata || {},
    });
  }

  router.get("/posts", async (req, res) => {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    const filters = [publicStatusFilter];
    const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
    const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";

    if (category) {
      filters.push({ category: { $regex: `^${escapeRegex(category)}$`, $options: "i" } });
    }
    if (search) {
      const expression = { $regex: escapeRegex(search), $options: "i" };
      filters.push({
        $or: [
          { title: expression },
          { excerpt: expression },
          { tags: expression },
        ],
      });
    }

    const query = filters.length === 1 ? filters[0] : { $and: filters };
    const [postsResult, totalResult, categoriesResult] = await Promise.allSettled([
      BlogModel.find(query)
        .sort({ publishedAt: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      BlogModel.countDocuments(query),
      BlogModel.distinct("category", publicStatusFilter),
    ]);
    if (postsResult.status === "rejected") throw postsResult.reason;

    const posts = postsResult.value;
    const total = totalResult.status === "fulfilled" ? totalResult.value : posts.length;
    const categories = categoriesResult.status === "fulfilled" ? categoriesResult.value : [];
    if (totalResult.status === "rejected" || categoriesResult.status === "rejected") {
      console.error(
        "Public post list metadata query failed:",
        totalResult.status === "rejected" ? totalResult.reason.name : categoriesResult.reason.name
      );
    }

    const serializedPosts = await Promise.all(posts.map(async (post) => {
      let metadataPost = post;
      let sources = [];
      try {
        metadataPost = await attachPublishedMetadata(post);
      } catch (error) {
        console.error("Published post metadata lookup failed:", error.name);
      }
      try {
        sources = await sourceLinksForPost(post);
      } catch (error) {
        console.error("Published post source lookup failed:", error.name);
      }
      return serializePublicPost(metadataPost, sources);
    }));
    res.json({
      posts: serializedPosts,
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
      categories: categories.filter(Boolean).sort(),
    });
  });

  router.get("/posts/:slug", async (req, res) => {
    let post = await BlogModel.findOne({
      $or: [{ slug: req.params.slug }, { _id: req.params.slug }],
    });

    // Older posts may not have a persisted slug. The list serializer still
    // gives those posts a stable slug derived from their title and ID, so
    // resolve that same value here when a direct slug lookup misses.
    if (!post && /-[a-f\d]{8}$/i.test(req.params.slug)) {
      const idSuffix = req.params.slug.slice(-8);
      const legacyPosts = await BlogModel.find({
        ...publicStatusFilter,
        slug: { $in: [null, ""] },
        _id: { $regex: `${idSuffix}$`, $options: "i" },
      }).limit(10);
      post = legacyPosts.find(
        (candidate) =>
          slugify(contentFromPost(candidate).title, candidate._id.toString()) ===
          req.params.slug
      ) || null;
    }

    if (
      !post ||
      (post.status && post.status !== "published")
    ) {
      return res.status(404).json({ error: "Post not found." });
    }
    let metadataPost = post;
    let sources = [];
    try {
      metadataPost = await attachPublishedMetadata(post);
    } catch (error) {
      console.error("Published post metadata lookup failed:", error.name);
    }
    try {
      sources = await sourceLinksForPost(post);
    } catch (error) {
      console.error("Published post source lookup failed:", error.name);
    }
    return res.json(serializePublicPost(metadataPost, sources));
  });

  router.get(
    "/dashboard/posts",
    requireAuth,
    async (req, res) => {
      const posts = await BlogModel.find({ authorId: req.user._id.toString() }).sort({
        updatedAt: -1,
      });
      const results = await Promise.all(
        posts.map(async (post) => {
          const revision = post.draftRevisionId
            ? await RevisionModel.findById(post.draftRevisionId)
            : null;
          return serializeWriterPost(post, revision);
        })
      );
      return res.json(results);
    }
  );

  router.post(
    "/dashboard/posts",
    requireAuth,
    requireCsrf,
    async (req, res) => {
      const content = normalizeContent(req.body);
      if (!content) {
        return res.status(400).json({ error: "Check the post fields and try again." });
      }

      const post = new BlogModel({
        ...content,
        author: req.user.email,
        authorId: req.user._id.toString(),
        status: "draft",
      });
      post.slug = post.slug || slugify(content.title, post._id.toString());
      await post.save();

      post.revisionCounter = 1;
      const revision = new RevisionModel({
        postId: post._id.toString(),
        version: 1,
        ...content,
        createdBy: req.user._id.toString(),
        status: "draft",
      });
      await revision.save();
      post.draftRevisionId = revision._id;
      await post.save();

      return res.status(201).json(serializeWriterPost(post, revision));
    }
  );

  router.get(
    "/dashboard/posts/:id",
    requireAuth,
    async (req, res) => {
      const post = await BlogModel.findOne({
        _id: req.params.id,
        authorId: req.user._id.toString(),
      });
      if (!post) {
        return res.status(404).json({ error: "Post not found." });
      }

      const revision = post.draftRevisionId
        ? await RevisionModel.findById(post.draftRevisionId)
        : null;
      return res.json(serializeWriterPost(post, revision));
    }
  );

  router.patch(
    "/dashboard/posts/:id",
    requireAuth,
    requireCsrf,
    async (req, res) => {
      const post = await BlogModel.findOne({
        _id: req.params.id,
        authorId: req.user._id.toString(),
      });
      if (!post) {
        return res.status(404).json({ error: "Post not found." });
      }
      if (post.status === "archived") {
        return res.status(409).json({
          error: "Archived posts must be restored by an admin before editing.",
        });
      }

      const currentRevision = post.draftRevisionId
        ? await RevisionModel.findById(post.draftRevisionId)
        : null;
      const base = currentRevision || (post.publishedContent || post);
      const content = normalizeContent(req.body, base);
      if (!content) {
        return res.status(400).json({ error: "Check the post fields and try again." });
      }

      post.revisionCounter = (post.revisionCounter || 0) + 1;
      const revision = new RevisionModel({
        postId: post._id.toString(),
        version: post.revisionCounter,
        ...content,
        createdBy: req.user._id.toString(),
        status: "draft",
      });
      await revision.save();
      post.draftRevisionId = revision._id;
      await post.save();

      return res.json(serializeWriterPost(post, revision));
    }
  );

  router.post(
    "/dashboard/posts/:id/publish",
    requireAuth,
    requireCsrf,
    async (req, res) => {
      const published = await withMongoTransaction(BlogModel, async (session) => {
        const postQuery = BlogModel.findOne({
          _id: req.params.id,
          authorId: req.user._id.toString(),
        });
        const post = await queryInSession(postQuery, session);
        if (!post) return { error: "Post not found.", status: 404 };
        if (post.status === "archived") {
          return { error: "Archived posts must be restored by an admin before publishing.", status: 409 };
        }
        if (post.status === "published" && !post.draftRevisionId) {
          return { post, unchanged: true };
        }

        const draft = post.draftRevisionId
          ? await queryInSession(RevisionModel.findById(post.draftRevisionId), session)
          : null;
        if (draft && (String(draft.postId) !== post._id.toString() || draft.status !== "draft")) {
          return { error: "The current draft revision is no longer publishable. Reload the story and try again.", status: 409 };
        }
        const content = normalizeContent(draft || post.publishedContent || post);
        if (!content) return { error: "Check the post fields and try again.", status: 400 };
        if (!content.title) return { error: "Add a title before publishing.", status: 400 };
        if (!content.body.trim()) return { error: "Add story text before publishing.", status: 400 };

        post.title = content.title;
        post.excerpt = content.excerpt || excerptFromBody(content.body);
        post.body = content.body;
        post.category = content.category;
        post.tags = content.tags;
        post.cover = content.cover;
        post.publishedContent = content;
        post.slug = post.slug || slugify(content.title, post._id.toString());
        post.status = "published";
        post.publishedAt = new Date();
        post.draftRevisionId = null;

        const revision = new RevisionModel({
          postId: post._id.toString(),
          version: (post.revisionCounter || 0) + 1,
          ...content,
          createdBy: req.user._id.toString(),
          status: "published",
        });
        post.revisionCounter = revision.version;
        await revision.save(session ? { session } : undefined);
        post.publishedRevisionId = revision._id;
        await post.save(session ? { session } : undefined);
        return { post };
      });
      if (published.error) return res.status(published.status).json({ error: published.error });
      return res.json(serializeWriterPost(published.post));
    }
  );

  router.post(
    "/dashboard/posts/:id/unpublish",
    requireAuth,
    requireCsrf,
    async (req, res) => {
      const post = await BlogModel.findOne({
        _id: req.params.id,
        authorId: req.user._id.toString(),
      });
      if (!post) {
        return res.status(404).json({ error: "Post not found." });
      }
      if (post.status === "archived") {
        return res.status(409).json({
          error: "Archived posts can only be restored to draft by an admin.",
        });
      }

      if (post.status === "published") {
        post.revisionCounter = (post.revisionCounter || 0) + 1;
        const revision = new RevisionModel({
          postId: post._id.toString(),
          version: post.revisionCounter,
          ...contentFromPost(post),
          createdBy: req.user._id.toString(),
          status: "draft",
        });
        await revision.save();
        post.draftRevisionId = revision._id;
      }
      post.status = "draft";
      post.publishedAt = null;
      await post.save();
      return res.json(serializeWriterPost(post, await RevisionModel.findById(post.draftRevisionId)));
    }
  );

  return router;
}

module.exports = createPostsRouter;
