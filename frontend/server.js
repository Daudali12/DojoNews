const express = require("express");
const fs = require("node:fs");
const path = require("node:path");

const app = express();
const port = Number(process.env.PORT) || 3000;
const buildDirectory = path.join(__dirname, "build");
const indexPath = path.join(buildDirectory, "index.html");
const apiOrigin = (process.env.REACT_APP_API_URL || "https://dojoblog-api-production.up.railway.app").replace(/\/+$/, "");

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function originFor(req) {
  return (process.env.PUBLIC_APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
}

function sendPage(req, res, { title, description, canonical, markup, type = "website", image = "", jsonLd }) {
  if (!fs.existsSync(indexPath)) return res.status(503).send("Frontend build is unavailable.");
  const safeTitle = escapeHtml(title);
  const safeDescription = escapeHtml(description);
  let html = fs.readFileSync(indexPath, "utf8")
    .replace(/<title>.*?<\/title>/i, `<title>${safeTitle} | Dojo News</title>`)
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${safeDescription}" />`)
    .replace("</head>", [
      `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
      `<meta property="og:type" content="${escapeHtml(type)}" />`,
      `<meta property="og:title" content="${safeTitle}" />`,
      `<meta property="og:description" content="${safeDescription}" />`,
      `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
      image ? `<meta property="og:image" content="${escapeHtml(image)}" /><meta name="twitter:card" content="summary_large_image" />` : `<meta name="twitter:card" content="summary" />`,
      `<meta name="twitter:title" content="${safeTitle}" />`,
      `<meta name="twitter:description" content="${safeDescription}" />`,
      jsonLd ? `<script type="application/ld+json">${jsonLd}</script>` : "",
      "</head>",
    ].filter(Boolean).join("\n"))
    .replace('<div id="root"></div>', `<div id="root">${markup}</div>`);
  return res.type("html").send(html);
}

async function apiJson(pathname) {
  const response = await fetch(`${apiOrigin}${pathname}`, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Public API returned ${response.status}.`);
  return response.json();
}

app.get("/", async (req, res) => {
  let articles = [];
  try {
    const result = await apiJson("/api/news?section=top&language=en,ur");
    articles = result.articles || [];
  } catch (error) {
    console.error("Homepage headlines unavailable:", error.message);
  }
  const cards = articles.slice(0, 6).map((article) => {
    const image = article.imageUrl
      ? `<img class="news-card-image" src="${escapeHtml(article.imageUrl)}" alt="" loading="lazy" />`
      : "";
    let link = "#top-stories";
    try {
      const parsedLink = new URL(article.link);
      if (["http:", "https:"].includes(parsedLink.protocol)) link = parsedLink.href;
    } catch {}
    const searchUrl = `https://news.google.com/search?q=${encodeURIComponent([article.title, article.source].filter(Boolean).join(" "))}`;
    return `<article class="news-card">${image}<div class="news-card-content"><div class="news-card-meta"><span>${escapeHtml(article.source)}</span><time>${escapeHtml(article.publishedAt)}</time></div><h3><a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.title)}</a></h3><p>${escapeHtml(article.description)}</p><a class="read-story" href="${escapeHtml(searchUrl)}" target="_blank" rel="noopener noreferrer">Find this story</a></div></article>`;
  }).join("");
  const markup = `<main class="news-home"><header class="news-toolbar"><div><p class="eyebrow">YOUR DAILY GLOBAL BRIEFING</p><h1>News that moves the world.</h1><p>AI, international markets and the stories shaping today.</p></div></header><section class="home-latest-stories"><div class="section-heading"><div><p class="eyebrow">LATEST HEADLINES</p><h2>Latest news</h2></div></div><div class="news-grid">${cards || "<p>No latest headlines are available right now.</p>"}</div></section></main>`;
  const canonical = originFor(req);
  return sendPage(req, res, {
    title: "Dojo News | Global Headlines",
    description: "Global headlines and the latest stories from Dojo News writers.",
    canonical,
    markup,
  });
});
app.get("/blogs", async (req, res) => {
  const params = new URLSearchParams({ limit: "10", page: String(Math.max(1, Number.parseInt(req.query.page, 10) || 1)) });
  for (const key of ["q", "category"]) {
    if (typeof req.query[key] === "string" && req.query[key].trim()) params.set(key, req.query[key].trim());
  }
  let result = { posts: [] };
  try {
    result = await apiJson(`/api/posts?${params.toString()}`);
  } catch (error) {
    console.error("Story list prerender data unavailable:", error.message);
  }
  const cards = (result.posts || []).map((post) => {
    const url = `/blogs/${encodeURIComponent(post.slug || post.id)}`;
    return `<article class="blog-preview"><a href="${escapeHtml(url)}"><p class="blog-author">Written by ${escapeHtml(post.author)}</p>${post.aiGenerated ? `<p class="ai-generated-label">AI-generated article</p>` : ""}<h2>${escapeHtml(post.title)}</h2><p class="post-category">${escapeHtml(post.category)}</p><p class="blog-excerpt">${escapeHtml(post.excerpt)}</p><span class="blog-read-more">Read story</span></a></article>`;
  }).join("");
  const markup = `<main class="blog-index"><header class="blog-index-header"><p class="eyebrow">DOJO JOURNAL</p><h1>Stories from our writers</h1><p>Ideas, perspectives, and stories from the Dojo community.</p></header><section><h2>Latest stories</h2>${cards || "<p>No published stories found.</p>"}</section></main>`;
  const canonical = `${originFor(req)}/blogs`;
  return sendPage(req, res, {
    title: "Stories from our writers",
    description: "Ideas and perspectives from the Dojo community.",
    canonical: req.query.page ? `${canonical}?page=${encodeURIComponent(req.query.page)}` : canonical,
    markup,
  });
});

app.get("/blogs/:slug", async (req, res, next) => {
  let post;
  try {
    post = await apiJson(`/api/posts/${encodeURIComponent(req.params.slug)}`);
  } catch {
    return res.status(404).send("Story not found.");
  }
  const image = typeof post.cover === "string" && post.cover.startsWith("https://") ? post.cover : "";
  const canonical = `${originFor(req)}/blogs/${encodeURIComponent(post.slug || req.params.slug)}`;
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.excerpt || "",
    ...(image ? { image } : {}),
    datePublished: post.publishedAt || undefined,
    dateModified: post.updatedAt || post.publishedAt || undefined,
    author: { "@type": "Person", name: post.author || "Dojo News" },
    mainEntityOfPage: canonical,
  }).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
  const sources = (post.sources || []).map((source) => `<li><a href="${escapeHtml(source.url)}" rel="noopener noreferrer">${escapeHtml(source.publisher)}: ${escapeHtml(source.headline)}</a></li>`).join("");
  const markup = `<main class="blog-details"><article>${image ? `<img class="post-cover" src="${escapeHtml(image)}" alt="" />` : ""}<p class="post-category">${escapeHtml(post.category)}</p>${post.aiGenerated ? `<p class="ai-generated-label">AI-generated article</p>` : ""}<h1>${escapeHtml(post.title)}</h1><p class="blog-author">Written by ${escapeHtml(post.author)}</p>${post.publishedAt ? `<time datetime="${escapeHtml(post.publishedAt)}">${escapeHtml(new Date(post.publishedAt).toLocaleDateString())}</time>` : ""}${post.excerpt ? `<p class="post-lead">${escapeHtml(post.excerpt)}</p>` : ""}<div class="post-body">${escapeHtml(post.body).replace(/\n/g, "<br />")}</div>${sources ? `<aside class="source-links"><h2>Supporting sources</h2><ul>${sources}</ul></aside>` : ""}</article></main>`;
  return sendPage(req, res, {
    title: post.title,
    description: post.excerpt || String(post.body || "").slice(0, 160),
    canonical,
    markup,
    type: "article",
    image,
    jsonLd,
  });
});

app.use(express.static(buildDirectory));
app.use((req, res, next) => {
  if (req.method !== "GET" || !fs.existsSync(indexPath)) return next();
  return res.sendFile(indexPath);
});

app.listen(port, () => console.log(`Dojo News frontend listening on ${port}`));
