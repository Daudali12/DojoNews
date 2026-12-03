const cors = require("cors");
const express = require("express");
const mongoose = require("mongoose");
const createBlogRouter = require("./routes/blogs");
const createNewsRouter = require("./routes/news");
const Blog = require("./models/Blog");

function createApp({
  BlogModel = Blog,
  newsApiKey = process.env.NEWSDATA_API_KEY,
  newsFetch = global.fetch,
  beforeRoutes,
} = {}) {
  const app = express();

  app.use(
    cors({
      origin: process.env.CLIENT_URL || "http://localhost:3000",
    })
  );
  app.use(express.json({ limit: "1mb" }));
  if (beforeRoutes) {
    app.use(beforeRoutes);
  }

  app.get("/health", (req, res) => {
    res.json({
      status: "ok",
      database: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
    });
  });
  app.use("/blogs", createBlogRouter(BlogModel));
  app.use("/api/news", createNewsRouter({ apiKey: newsApiKey, fetchImpl: newsFetch }));

  app.use((req, res) => {
    res.status(404).json({ error: "Route not found." });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) {
      return next(error);
    }

    console.error("Request failed:", error.name);
    res.status(error.status || 500).json({
      error: error.status === 400 ? "Invalid request body." : "Internal server error.",
    });
  });

  return app;
}

module.exports = createApp;
