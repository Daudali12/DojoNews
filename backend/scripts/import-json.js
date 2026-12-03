require("dotenv").config();

const fs = require("node:fs/promises");
const path = require("node:path");
const mongoose = require("mongoose");
const Blog = require("../models/Blog");

async function importBlogs() {
  const mongoUri = process.env.MONGODB_URI && process.env.MONGODB_URI.trim();
  if (!mongoUri) {
    throw new Error("Set MONGODB_URI in backend/.env before importing blogs.");
  }

  const filePath = path.resolve(__dirname, "../data/db.json");
  const data = JSON.parse(await fs.readFile(filePath, "utf8"));
  if (!Array.isArray(data.blogs)) {
    throw new Error("backend/data/db.json must contain a blogs array.");
  }

  await mongoose.connect(mongoUri);
  let imported = 0;
  let skipped = 0;

  for (const blog of data.blogs) {
    if (!blog.id || !blog.title || !blog.body || !blog.author) {
      throw new Error("Every blog in backend/data/db.json must have id, title, body, and author.");
    }

    const result = await Blog.updateOne(
      { _id: String(blog.id) },
      {
        $setOnInsert: {
          _id: String(blog.id),
          title: blog.title,
          body: blog.body,
          author: blog.author,
        },
      },
      { upsert: true }
    );

    if (result.upsertedCount) {
      imported += 1;
    } else {
      skipped += 1;
    }
  }

  console.log(`Imported ${imported} blogs; left ${skipped} existing blogs unchanged.`);
}

importBlogs()
  .catch((error) => {
    console.error("Blog import failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
