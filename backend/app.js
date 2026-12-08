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
const createPostsRouter = require("./routes/posts");
const createAgentRouter = require("./routes/agent");
const AgentWorkflow = require("./models/AgentWorkflow");
const VectorChunk = require("./models/VectorChunk");
const WorkspaceItem = require("./models/WorkspaceItem");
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

function markdownHtml(value) {
  const inline = (text) => escapeHtml(text).replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>").replace(/_([^_\n]+)_/g, "<em>$1</em>").replace(/`([^`]+)`/g, "<code>$1</code>");
  return String(value || "").trim().split(/\n\s*\n/).map((block) => {
    const lines = block.split("\n");
    const heading = lines.length === 1 && lines[0].match(/^(#{1,4})\s+(.+)$/);
    if (heading) return `<h${heading[1].length + 1}>${inline(heading[2])}</h${heading[1].length + 1}>`;
    if (lines.every((line) => /^\s*[-*+]\s+/.test(line))) return `<ul>${lines.map((line) => `<li>${inline(line.replace(/^\s*[-*+]\s+/, ""))}</li>`).join("")}</ul>`;
    if (lines.every((line) => /^\s*\d+[.)]\s+/.test(line))) return `<ol>${lines.map((line) => `<li>${inline(line.replace(/^\s*\d+[.)]\s+/, ""))}</li>`).join("")}</ol>`;
    if (lines.every((line) => /^\s*>\s?/.test(line))) return `<blockquote>${lines.map((line) => `<p>${inline(line.replace(/^\s*>\s?/, ""))}</p>`).join("")}</blockquote>`;
    return `<p>${lines.map(inline).join("<br />")}</p>`;
  }).join("");
}

function safeExternalUrl(value) {
  try {
    const parsed = new URL(value);
    if (["http:", "https:"].includes(parsed.protocol)) return parsed.href;
  } catch {}
  return "#";
}

function slugFallback(title, id) {
  const base = String(title || "post")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  const suffix = String(id || "").replace(/[^a-z0-9]/gi, "").slice(-8).toLowerCase();
  return `${base || "post"}-${suffix}`;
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
  NewsItemModel = NewsItem,
  StoryModel = Story,
  SourceModel = Source,
  JobModel = Job,
  UserModel = User,
  SettingsModel = AutomationSettings,
  AuditEventModel = AuditEvent,
  AgentWorkflowModel = AgentWorkflow,
  WorkspaceItemModel = WorkspaceItem,
  VectorChunkModel = VectorChunk,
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
    app.use(["/api/auth", "/api/dashboard", "/api/admin", "/api/agent"], (req, res) => {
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
  app.use(["/api/auth", "/api/dashboard", "/api/admin", "/api/agent"], sessionMiddleware);
  app.use("/api/auth", createAuthRouter({ UserModel }));
  app.use("/api/admin", createAdminRouter({
    BlogModel,
    SourceModel,
    JobModel,
    SettingsModel,
    AuditEventModel,
    UserModel,
    RevisionModel,
    NewsItemModel,
    StoryModel,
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
      const origin = pageOrigin(req).replace(/\/+$/, "");
      const baseEntries = [
        `  <url>\n    <loc>${xmlEscape(`${origin}/`)}</loc>\n  </url>`,
        `  <url>\n    <loc>${xmlEscape(`${origin}/blogs`)}</loc>\n  </url>`,
      ];
      const urls = baseEntries.concat(posts
        .map((post) => {
          const content = post.publishedContent || post;
          const slug = post.slug || slugFallback(content.title, post._id);
          if (!slug) return "";
          const lastModified = post.updatedAt || post.publishedAt || post.createdAt;
          return [
            "  <url>",
            `    <loc>${xmlEscape(`${origin}/blogs/${encodeURIComponent(slug)}`)}</loc>`,
            lastModified ? `    <lastmod>${new Date(lastModified).toISOString()}</lastmod>` : "",
            "  </url>",
          ].filter(Boolean).join("\n");
        })
        .filter(Boolean))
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
      const categories = ["all", "politics", "ai", "cybersecurity", "markets"];
      const selectedCategory = categories.includes(String(req.query.category || "").toLowerCase()) ? String(req.query.category || "all").toLowerCase() : "all";
      const storiesPage = Math.max(1, Number.parseInt(req.query.storiesPage, 10) || 1);
      const storiesPerPage = 3;
      const newsFilter = { publishedAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000), $lte: new Date() } };
      if (selectedCategory !== "all") newsFilter.category = selectedCategory;
      const [news, posts, totalPosts] = await Promise.all([
        NewsItemModel.find(newsFilter).sort({ publishedAt: -1, _id: 1 }).limit(12),
        BlogModel.find({
        $or: [{ status: "published" }, { status: { $exists: false } }],
        }).sort({ publishedAt: -1, createdAt: -1 }).skip((storiesPage - 1) * storiesPerPage).limit(storiesPerPage),
        BlogModel.countDocuments({ $or: [{ status: "published" }, { status: { $exists: false } }] }),
      ]);
      const newsCard = (article, featured = false) => {
        let url = "#top-stories";
        try { const parsed = new URL(article.sourceUrl); if (["http:", "https:"].includes(parsed.protocol)) url = parsed.href; } catch {}
        return `<article class="news-card${featured ? " news-card--featured" : ""}"><div class="news-card-content"><div class="news-card-meta"><span>${escapeHtml(article.publisher)}</span><time datetime="${escapeHtml(article.publishedAt?.toISOString?.() || article.publishedAt || "")}">${escapeHtml(new Date(article.publishedAt).toLocaleString())}</time></div><h3><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.headline)}</a></h3>${article.excerpt ? `<p>${escapeHtml(article.excerpt)}</p>` : ""}<a class="read-story" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Read at source &rarr;</a></div></article>`;
      };
      const latestHeadlines = news.slice(1).map((item) => newsCard(item)).join("");
      const cards = posts.map((post) => {
        const content = post.publishedContent || post;
        const link = `/blogs/${encodeURIComponent(post.slug || post._id)}`;
        const excerpt = String(content.excerpt || content.body || "").trim();
        return `<article class="writer-story-card"><p class="eyebrow">${escapeHtml(content.category)}</p><h3><a href="${escapeHtml(link)}">${escapeHtml(content.title)}</a></h3><p>${escapeHtml(excerpt.length > 180 ? `${excerpt.slice(0, 177).trimEnd()}...` : excerpt)}</p><a class="writer-story-read" href="${escapeHtml(link)}">Read story &rarr;</a></article>`;
      }).join("");
      const storiesPages = Math.max(1, Math.ceil(totalPosts / storiesPerPage));
      const storiesPageLink = (target, label, disabled) => {
        const params = new URLSearchParams(req.query);
        if (target > 1) params.set("storiesPage", String(target)); else params.delete("storiesPage");
        return `<a class="pagination-link${disabled ? " is-disabled" : ""}"${disabled ? ' aria-disabled="true"' : ` href="/?${escapeHtml(params.toString())}#writer-stories-title"`}>${label}</a>`;
      };
      const storiesPagination = storiesPages > 1
        ? `<nav class="pagination" aria-label="Homepage story pages">${storiesPageLink(storiesPage - 1, "Previous", storiesPage <= 1)}<span>Page ${storiesPage} of ${storiesPages}</span>${storiesPageLink(storiesPage + 1, "Next", storiesPage >= storiesPages)}</nav>`
        : "";
      const categoryOptions = [["all", "All topics"], ["politics", "Politics"], ["ai", "AI"], ["cybersecurity", "Cybersecurity"], ["markets", "Markets"]].map(([id, label]) => `<option value="${id}"${selectedCategory === id ? " selected" : ""}>${label}</option>`).join("");
      const markup = `<main class="news-home"><header class="news-toolbar"><div><p class="eyebrow">YOUR DAILY GLOBAL BRIEFING</p><h1 class="news-tagline">News that moves the world.</h1><p class="toolbar-copy">AI, international markets and the stories shaping today.</p></div><form class="language-control" method="get" action="/"><label for="home-category">Category</label><select id="home-category" name="category" onchange="this.form.submit()">${categoryOptions}</select><noscript><button type="submit">Apply</button></noscript></form></header><div class="breaking-strip"><span class="breaking-label">THE BRIEF</span><span>Recent stories from configured GDELT and publisher RSS sources</span></div><section class="lead-section" id="top-stories"><div class="section-heading"><div><p class="eyebrow">EDITOR'S PICK</p><h2>Top story</h2></div><span class="section-kicker">GLOBAL / TODAY</span></div>${news[0] ? newsCard(news[0], true) : `<div class="lead-placeholder"><p class="eyebrow">SOURCE FEED</p><h2>No fresh headlines are available right now.</h2><p>Headlines appear after the background worker checks configured sources.</p></div>`}</section><section class="home-latest-stories"><div class="section-heading"><div><p class="eyebrow">LATEST HEADLINES</p><h2>Latest news</h2></div><a href="#top-stories">Back to top &uarr;</a></div>${latestHeadlines ? `<div class="news-grid">${latestHeadlines}</div>` : `<p class="feed-notice">No more fresh headlines found.</p>`}</section><section class="home-writer-stories" id="writer-stories-title"><div class="section-heading"><div><p class="eyebrow">DOJO JOURNAL</p><h2>Latest stories</h2></div><a href="/blogs">All stories &rarr;</a></div><div class="writer-story-grid">${cards || "<p>No stories published yet.</p>"}</div>${storiesPagination}</section><footer class="news-footer"><span>DOJO NEWS</span><span>Headlines link to their original publishers.</span></footer></main>`;
      const description = "Global headlines and the latest stories from Dojo News writers.";
      return res.type("html").send(renderPage(indexPath, {
        title: "Global Headlines", description,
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
        conditions.push({ $or: [{ title: expression }, { excerpt: expression }, { tags: expression }] });
      }
      const filter = conditions.length === 1 ? statusFilter : { $and: conditions };
      const [posts, total, categories] = await Promise.all([
        BlogModel.find(filter).sort({ publishedAt: -1, createdAt: -1 }).skip((page - 1) * limit).limit(limit),
        BlogModel.countDocuments(filter),
        BlogModel.distinct("category", statusFilter),
      ]);
      const cards = await Promise.all(posts.map(async (post) => {
        const content = post.publishedContent || post;
        const link = `/blogs/${encodeURIComponent(post.slug || slugFallback(content.title, post._id))}`;
        const query = new URLSearchParams(req.query); query.delete("page");
        const backTo = `/blogs${query.size ? `?${query.toString()}` : ""}`;
        const excerpt = String(content.excerpt || content.body || "").trim();
        const summary = excerpt.length > 180 ? `${excerpt.slice(0, 177).trimEnd()}...` : excerpt;
        let aiMeta = "";
        if (post.origin === "automated") {
          const revision = post.publishedRevisionId ? await RevisionModel.findById(post.publishedRevisionId).catch(() => null) : null;
          const meta = revision?.modelMetadata || {};
          const chip = meta.provider ? `<span class="model-meta-chip">${escapeHtml(meta.provider)}${meta.model ? ` &middot; ${escapeHtml(meta.model)}` : ""}</span>` : "";
          aiMeta = `<div class="ai-article-meta"><p class="ai-generated-label">AI-generated article</p>${chip}</div>`;
        }
        return `<article class="blog-preview"><a href="${escapeHtml(link)}?backTo=${encodeURIComponent(backTo)}"><p class="blog-author">Written by ${escapeHtml(post.author)}</p>${aiMeta}<h3>${escapeHtml(content.title)}</h3><p class="post-category">${escapeHtml(content.category)}</p>${summary ? `<p class="blog-excerpt">${escapeHtml(summary)}</p>` : ""}<span class="blog-read-more">Read story &rarr;</span></a></article>`;
      }));
      const selectedCategory = typeof req.query.category === "string" ? req.query.category : "";
      const categoryOptions = categories.map((item) => `<option value="${escapeHtml(item)}"${item.toLowerCase() === selectedCategory.toLowerCase() ? " selected" : ""}>${escapeHtml(item)}</option>`).join("");
      const clear = search || selectedCategory ? `<a class="filter-clear" href="/blogs">Clear filters</a>` : "";
      const pages = Math.max(1, Math.ceil(total / limit));
      const pageLink = (target, label, disabled) => { const params = new URLSearchParams(req.query); if (target > 1) params.set("page", String(target)); else params.delete("page"); return `<a class="pagination-link${disabled ? " is-disabled" : ""}"${disabled ? ' aria-disabled="true"' : ` href="/blogs?${escapeHtml(params.toString())}"`}>${label}</a>`; };
      const pagination = posts.length ? `<nav class="pagination" aria-label="Story pages">${pageLink(page - 1, "Previous", page <= 1)}<span>Page ${page} of ${pages}</span>${pageLink(page + 1, "Next", page >= pages)}</nav>` : "";
      const markup = `<main class="blog-index"><header class="blog-index-header"><p class="eyebrow">DOJO JOURNAL</p><h1>Stories from our writers</h1><p>Ideas, perspectives, and stories from the Dojo community.</p></header><form class="post-filters" method="get" action="/blogs"><label for="post-search">Search stories</label><input id="post-search" name="q" type="search" value="${escapeHtml(search)}" placeholder="Title, excerpt, or tag" /><label for="post-category">Category</label><select id="post-category" name="category"><option value="">All categories</option>${categoryOptions}</select><button type="submit">Search</button>${clear}</form><section class="blog-list" aria-labelledby="blog-list-title"><h2 class="blog-list-title" id="blog-list-title">Latest stories</h2>${cards.join("") || `<div class="blog-empty-state"><h2>${search || selectedCategory ? "No matching stories" : "No stories published yet"}</h2><p>${search || selectedCategory ? "Try changing or clearing your filters." : "Sign in to share the first story with the community."}</p>${clear}</div>`}${pagination}</section></main>`;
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
      const revision = post.origin === "automated" && post.publishedRevisionId ? await RevisionModel.findById(post.publishedRevisionId) : null;
      const sourceItems = revision?.sourceIds?.length ? await NewsItemModel.find({ _id: { $in: revision.sourceIds } }).lean() : [];
      const metadata = revision?.modelMetadata || {};
      const sourcesMarkup = sourceItems.map((source) => `<li><a href="${escapeHtml(safeExternalUrl(source.sourceUrl))}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.publisher || "Original source")}: ${escapeHtml(source.headline || "")}</a></li>`).join("");
      const tagsMarkup = content.tags?.length ? `<p class="post-tags">Tags: ${content.tags.map(escapeHtml).join(", ")}</p>` : "";
      const modelMarkup = metadata.provider ? `<span class="model-meta-chip">Generated with ${escapeHtml(metadata.provider)}${metadata.model ? ` &middot; ${escapeHtml(metadata.model)}` : ""}</span>` : "";
      const backTo = typeof req.query.backTo === "string" && /^\/blogs(?:\?|$)/.test(req.query.backTo) ? req.query.backTo : "/blogs";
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
          `<div id="root"><main class="blog-details"><article><a class="back-link" href="${escapeHtml(backTo)}">Back to stories</a>${socialImage ? `<img class="post-cover" src="${escapeHtml(socialImage)}" alt="" />` : ""}<p class="post-category">${escapeHtml(content.category)}</p>${post.origin === "automated" ? `<div class="ai-article-meta"><p class="ai-generated-label">AI-generated article</p>${modelMarkup}</div>` : ""}<h1>${title}</h1><p class="blog-author">Written by ${escapeHtml(post.author)}</p>${post.publishedAt ? `<time datetime="${escapeHtml(post.publishedAt)}">${escapeHtml(new Date(post.publishedAt).toLocaleDateString())}</time>` : ""}${content.excerpt ? `<p class="post-lead">${escapeHtml(content.excerpt)}</p>` : ""}<div class="post-body">${markdownHtml(content.body)}</div>${sourcesMarkup ? `<aside class="source-links"><h2>Supporting sources</h2><ul>${sourcesMarkup}</ul></aside>` : ""}${tagsMarkup}</article></main></div>`
        );
      return res.type("html").send(html);
    });
  app.use("/blogs", createBlogRouter(BlogModel));
  app.use("/api", createPostsRouter({ BlogModel, RevisionModel, NewsItemModel, StoryModel }));
  app.use("/api/agent", createAgentRouter({
    AgentWorkflowModel,
    WorkspaceItemModel,
    VectorChunkModel,
    BlogModel,
    NewsItemModel,
    JobModel,
  }));

  const buildPath = path.resolve(__dirname, "..", "frontend", "build");
  const spaIndexPath = path.join(buildPath, "index.html");
  if (fs.existsSync(buildPath)) {
    app.use(express.static(buildPath));
    app.get(/^\/(?!api(?:\/|$)|blogs(?:\/|$)|health$).*/, (req, res, next) => {
      if (!String(req.headers.accept || "").includes("text/html") || !fs.existsSync(spaIndexPath)) {
        return next();
      }
      return res.sendFile(spaIndexPath);
    });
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
