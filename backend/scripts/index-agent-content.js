require("dotenv").config();

const mongoose = require("mongoose");
const Blog = require("../models/Blog");
const NewsItem = require("../models/NewsItem");
const VectorChunk = require("../models/VectorChunk");
const WorkspaceItem = require("../models/WorkspaceItem");
const { upsertVectorDocument } = require("../agent/embeddings");

function blogContent(post) {
  const content = post.status === "published" ? (post.publishedContent || post) : post;
  return [
    content.title,
    content.excerpt,
    content.category,
    ...(content.tags || []),
    content.body,
  ].filter(Boolean).join("\n");
}

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error("Set MONGODB_URI before indexing newsroom content.");
  }
  if (!process.env.GEMINI_API_KEY || (process.env.AI_PROVIDER || "stub") !== "gemini") {
    throw new Error("Set GEMINI_API_KEY and AI_PROVIDER=gemini to create searchable embeddings.");
  }
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
  });

  let indexed = 0;
  const posts = await Blog.find({ status: { $in: ["draft", "published"] } }).lean();
  const eligiblePostIds = posts.map((post) => String(post._id));
  await VectorChunk.deleteMany({
    sourceType: "blog",
    sourceId: { $nin: eligiblePostIds },
  });
  for (const post of posts) {
    const isPublic = post.status === "published";
    await VectorChunk.deleteMany({
      sourceType: "blog",
      sourceId: String(post._id),
    });
    await upsertVectorDocument(VectorChunk, {
      workspaceId: isPublic ? "public" : post.authorId,
      ownerId: isPublic ? null : post.authorId,
      visibility: isPublic ? "public" : "private",
      sourceType: "blog",
      sourceId: String(post._id),
      title: (isPublic ? post.publishedContent || post : post).title || "",
      text: blogContent(post),
    });
    indexed += 1;
  }

  const newsItems = await NewsItem.find({
    publishedAt: { $gte: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000) },
  }).lean();
  for (const item of newsItems) {
    await upsertVectorDocument(VectorChunk, {
      workspaceId: "public",
      ownerId: null,
      visibility: "public",
      sourceType: "news_item",
      sourceId: String(item._id),
      title: item.headline || "",
      text: [item.headline, item.publisher, item.category, item.excerpt].filter(Boolean).join("\n"),
    });
    indexed += 1;
  }

  const tasks = await WorkspaceItem.find({}).lean();
  for (const item of tasks) {
    await upsertVectorDocument(VectorChunk, {
      workspaceId: item.ownerId,
      ownerId: item.ownerId,
      visibility: "private",
      sourceType: "workspace_item",
      sourceId: String(item._id),
      title: item.title,
      text: [item.title, item.description, ...(item.tags || [])].filter(Boolean).join("\n"),
    });
    indexed += 1;
  }
  console.log(`Indexed ${indexed} newsroom records for vector retrieval.`);
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(`Could not index newsroom content: ${error.message}`);
      process.exitCode = 1;
    })
    .finally(async () => {
      await mongoose.disconnect();
    });
}

module.exports = { blogContent, main };
