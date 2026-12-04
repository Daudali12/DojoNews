const cors = require("cors");
const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const session = require("express-session");
const MongoStore = require("connect-mongo").default;
const createAuthRouter = require("./routes/auth");
const createAdminRouter = require("./routes/admin");
const createBlogRouter = require("./routes/blogs");
const createNewsRouter = require("./routes/news");
const createPostsRouter = require("./routes/posts");
const Blog = require("./models/Blog");
const Job = require("./models/Job");
const PostRevision = require("./models/PostRevision");
const NewsItem = require("./models/NewsItem");
const Story = require("./models/Story");
const Source = require("./models/Source");
const User = require("./models/User");
const AutomationSettings = require("./models/AutomationSettings");
const AuditEvent = require("./models/AuditEvent");

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function xmlEscape(value) {
  return escapeHtml(value)
    .replace(/'/g, "&apos;");
}

function pageOrigin(req) {
  return (process.env.PUBLIC_APP_URL ||
    (process.env.NODE_ENV === "production"
      ? "https://dojo-news-xjt6.vercel.app"
      : `${req.protocol}://${req.get("host")}`)).replace(/\/+$/, "");
}

function renderPage(indexPath, { title, description, canonical, markup }) {
  let html = fs.readFileSync(indexPath, "utf8");
  html = html
    .replace(/<title>.*?<\/title>/i, `<title>${escapeHtml(title)} | Dojo News</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${escapeHtml(description)}" />`
    )
    .replace(
      "</head>",
      `<link rel="canonical" href="${escapeHtml(canonical)}" />\n` +
        `<meta property="og:type" content="website" />\n` +
        `<meta property="og:title" content="${escapeHtml(title)}" />\n` +
        `<meta property="og:description" content="${escapeHtml(description)}" />\n` +
        `<meta property="og:url" content="${escapeHtml(canonical)}" />\n</head>`
    )
    .replace('<div id="root"></div>', `<div id="root">${markup}</div>`);
  return html;
}

function createApp({
  BlogModel = Blog,
  RevisionModel = PostRevision,
  SourceModel = Source,
  JobModel = Job,
  UserModel = User,
  SettingsModel = AutomationSettings,
  AuditEventModel = AuditEvent,
  newsApiKey = process.env.NEWSDATA_API_KEY,
  newsProviderUrl = process.env.NEWS_API_URL,
  newsFetch = global.fetch,
  beforeRoutes,
  sessionStore,
  sessionSecret = process.env.SESSION_SECRET,
  verifyFeedUrl,
} = {}) {
  const app = express();
  const productionWithoutSessionSecret =
    process.env.NODE_ENV === "production" && !sessionSecret;
  if (process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
    if (productionWithoutSessionSecret) {
      console.error("SESSION_SECRET is missing. Authentication endpoints are disabled until it is configured.");
    }
  }

  const defaultClientOrigin =
    process.env.NODE_ENV === "production"
      ? "https://dojo-news-xjt6.vercel.app"
      : "http://localhost:3000";
  const allowedOrigins = [
    process.env.CLIENT_URL && process.env.CLIENT_URL.replace(/\/+$/, ""),
    defaultClientOrigin,
  ].filter((origin, index, origins) => origin && origins.indexOf(origin) === index);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin.replace(/\/+$/, ""))) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));
  if (productionWithoutSessionSecret) {
    app.use(["/api/auth", "/api/dashboard", "/api/admin"], (req, res) => {
      res.status(503).json({ error: "Authentication service is not configured." });
    });
  }
  if (beforeRoutes) {
    app.use(beforeRoutes);
  }

  const store =
    sessionStore ||
    (process.env.NODE_ENV === "production"
      ? MongoStore.create({
          mongoUrl: process.env.MONGODB_URI,
          collectionName: "sessions",
          ttl: 7 * 24 * 60 * 60,
          autoRemove: "native",
          mongoOptions: {
            serverSelectionTimeoutMS: 8000,
            connectTimeoutMS: 8000,
          },
        })
      : undefined);

  const sessionMiddleware = session({
    name: "dojo.sid",
    secret: sessionSecret || "development-only-session-secret",
    store,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    },
  });
  app.locals.UserModel = UserModel;
  app.use(["/api/auth", "/api/dashboard", "/api/admin"], sessionMiddleware);
  app.use("/api/auth", createAuthRouter({ UserModel }));
  app.use("/api/admin", createAdminRouter({
    SourceModel,
    JobModel,
    SettingsModel,
    AuditEventModel,
    UserModel,
    RevisionModel,
    NewsItemModel: NewsItem,
    StoryModel: Story,
    verifyFeedUrl,
  }));

  app.get("/health", (req, res) => {
    const databaseConnected = mongoose.connection.readyState === 1;
    const ready = databaseConnected && !productionWithoutSessionSecret;
    res.status(ready ? 200 : 503).json({
      status: ready ? "ok" : "degraded",
      database: databaseConnected ? "connected" : "disconnected",
      authentication: productionWithoutSessionSecret ? "not_configured" : "configured",
    });
  });
    app.get("/robots.txt", (req, res) => {
      const origin = pageOrigin(req);
      res.type("text/plain").send(
        `User-agent: *\nAllow: /\nSitemap: ${origin.replace(/\/+$/, "")}/sitemap.xml\n`
      );
    });
    app.get("/sitemap.xml", async (req, res) => {
      const posts = await BlogModel.find(
        { $or: [{ status: "published" }, { status: { $exists: false } }] }
      ).sort({ publishedAt: -1, createdAt: -1 });
      const origin = pageOrigin(req);
      const urls = posts
        .map((post) => {
          const content = post.publishedContent || post;
          const slug = post.slug;
          if (!slug) return "";
          const lastModified = post.updatedAt || post.publishedAt || post.createdAt;
          return [
            "  <url>",
            `    <loc>${xmlEscape(`${origin.replace(/\/+$/, "")}/blogs/${encodeURIComponent(slug)}`)}</loc>`,
            lastModified ? `    <lastmod>${new Date(lastModified).toISOString()}</lastmod>` : "",
            "  </url>",
          ].filter(Boolean).join("\n");
        })
        .filter(Boolean)
        .join("\n");
      res.type("application/xml").send(
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
      );
    });
    app.get("/", async (req, res, next) => {
      if (!String(req.headers.accept || "").includes("text/html")) return next();
      const buildPath = path.resolve(__dirname, "..", "frontend", "build");
      const indexPath = path.join(buildPath, "index.html");
      if (!fs.existsSync(indexPath)) return next();
      const posts = await BlogModel.find({
        $or: [{ status: "published" }, { status: { $exists: false } }],
      }).sort({ publishedAt: -1, createdAt: -1 }).limit(4);
      const cards = posts.map((post) => {
        const content = post.publishedContent || post;
        const link = `/blogs/${encodeURIComponent(post.slug || post._id)}`;
        return `<article class="home-story-card"><p class="post-category">${escapeHtml(content.category)}</p><h3><a href="${escapeHtml(link)}">${escapeHtml(content.title)}</a></h3><p>${escapeHtml(content.excerpt || content.body?.slice(0, 220) || "")}</p><a class="read-story" href="${escapeHtml(link)}">Read story</a></article>`;
      }).join("");
      const markup = `<main class="news-home"><header class="news-toolbar"><p class="eyebrow">YOUR DAILY GLOBAL BRIEFING</p><h1>News that moves the world.</h1><p>AI, international markets and the stories shaping today.</p></header><section class="home-latest-stories"><p class="eyebrow">DOJO JOURNAL</p><h2>Latest stories</h2><div class="news-grid">${cards || "<p>No published stories yet.</p>"}</div><p><a href="/blogs">Browse all stories</a></p></section></main>`;
      const description = "Global headlines and the latest stories from Dojo News writers.";
      return res.type("html").send(renderPage(indexPath, {
        title: "Dojo News | Global Headlines", description,
        canonical: pageOrigin(req), markup,
      }));
    });
    app.get("/blogs", async (req, res, next) => {
      if (!String(req.headers.accept || "").includes("text/html")) return next();
      const buildPath = path.resolve(__dirname, "..", "frontend", "build");
      const indexPath = path.join(buildPath, "index.html");
      if (!fs.existsSync(indexPath)) return next();
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      const limit = 10;
      const statusFilter = { $or: [{ status: "published" }, { status: { $exists: false } }] };
      const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
      const search = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
      const conditions = [statusFilter];
      if (category) conditions.push({ category: { $regex: `^${category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } });
      if (search) {
        const expression = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
        conditions.push({ $or: [{ title: expression }, { excerpt: expression }, { body: expression }, { tags: expression }] });
      }
      const filter = conditions.length === 1 ? statusFilter : { $and: conditions };
      const posts = await BlogModel.find(filter).sort({ publishedAt: -1, createdAt: -1 }).skip((page - 1) * limit).limit(limit);
      const cards = posts.map((post) => {
        const content = post.publishedContent || post;
        const link = `/blogs/${encodeURIComponent(post.slug || post._id)}`;
        return `<article class="blog-preview"><a href="${escapeHtml(link)}"><p class="blog-author">Written by ${escapeHtml(post.author)}</p><h2>${escapeHtml(content.title)}</h2><p class="post-category">${escapeHtml(content.category)}</p><p class="blog-excerpt">${escapeHtml(content.excerpt || content.body?.slice(0, 180) || "")}</p><span class="blog-read-more">Read story</span></a></article>`;
      }).join("");
      const markup = `<main class="blog-index"><header class="blog-index-header"><p class="eyebrow">DOJO JOURNAL</p><h1>Stories from our writers</h1><p>Ideas, perspectives, and stories from the Dojo community.</p></header><section><h2>Latest stories</h2>${cards || "<p>No published stories found.</p>"}</section></main>`;
      const canonical = `${pageOrigin(req)}/blogs`;
      return res.type("html").send(renderPage(indexPath, {
        title: "Stories from our writers", description: "Ideas and perspectives from the Dojo community.", canonical, markup,
      }));
    });
    app.get("/blogs/:slug", async (req, res, next) => {
      const accept = String(req.headers.accept || "");
      if (!accept.includes("text/html")) {
        return next();
      }
      const post = await BlogModel.findOne({
        $or: [{ slug: req.params.slug }, { _id: req.params.slug }],
      });
      if (!post || (post.status && post.status !== "published")) {
        return res.status(404).send("Post not found.");
      }
      const buildPath = path.resolve(__dirname, "..", "frontend", "build");
      const indexPath = path.join(buildPath, "index.html");
      if (!fs.existsSync(indexPath)) {
        return next();
      }
      const content = post.publishedContent || post;
      const title = escapeHtml(content.title || "Dojo News");
      const description = escapeHtml(content.excerpt || content.body?.slice(0, 160) || "");
      const socialImage = typeof content.cover === "string" && content.cover.startsWith("https://")
        ? content.cover
        : "";
      const origin = pageOrigin(req);
      const canonical = `${origin.replace(/\/+$/, "")}/blogs/${encodeURIComponent(post.slug || req.params.slug)}`;
      const articleJson = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Article",
        headline: content.title,
        description: content.excerpt || "",
        image: socialImage || undefined,
        datePublished: post.publishedAt || post.createdAt,
        dateModified: post.updatedAt || post.publishedAt || post.createdAt,
        author: { "@type": "Organization", name: post.author || "Dojo News" },
        mainEntityOfPage: canonical,
      }).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
      let html = fs.readFileSync(indexPath, "utf8");
      html = html
        .replace(/<title>.*?<\/title>/i, `<title>${title} | Dojo News</title>`)
        .replace(
          /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="description" content="${description}" />`
        )
        .replace(
          "</head>",
          `<link rel="canonical" href="${escapeHtml(canonical)}" />\n` +
          `<meta property="og:type" content="article" />\n` +
          `<meta property="og:title" content="${title}" />\n` +
          `<meta property="og:description" content="${description}" />\n` +
          `<meta property="og:url" content="${escapeHtml(canonical)}" />\n` +
          (socialImage ? `<meta property="og:image" content="${escapeHtml(socialImage)}" />\n<meta name="twitter:card" content="summary_large_image" />\n` : `<meta name="twitter:card" content="summary" />\n`) +
          `<meta name="twitter:title" content="${title}" />\n` +
          `<meta name="twitter:description" content="${description}" />\n` +
          `<script type="application/ld+json">${articleJson}</script>\n</head>`
        )
        .replace(
          '<div id="root"></div>',
          `<div id="root"><article><h1>${title}</h1><p>${description}</p>${escapeHtml(content.body || "")}</article></div>`
        );
      return res.type("html").send(html);
    });
  app.use("/blogs", createBlogRouter(BlogModel));
  app.use("/api/news", createNewsRouter({
    apiKey: newsApiKey,
    providerUrl: newsProviderUrl,
    fetchImpl: newsFetch,
  }));
  app.use("/api", createPostsRouter({ BlogModel, RevisionModel }));

  const buildPath = path.resolve(__dirname, "..", "frontend", "build");
  if (fs.existsSync(buildPath)) {
    app.use(express.static(buildPath));
  }

  app.use((req, res) => {
    res.status(404).json({ error: "Route not found." });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) {
      return next(error);
    }

    console.error(
      "Request failed:",
      req.method,
      req.path,
      error.name,
      error.message
    );
    res.status(error.status || 500).json({
      error: error.status === 400
        ? "Invalid request body."
        : error.status === 413
          ? "Request body is too large."
          : "Internal server error.",
    });
  });

  return app;
}

module.exports = createApp;
