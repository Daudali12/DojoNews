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

function safeExternalUrl(value) {
  try {
    const parsed = new URL(value);
    if (["http:", "https:"].includes(parsed.protocol)) return parsed.href;
  } catch {}
  return "#";
}

function xmlEscape(value) {
  return escapeHtml(value).replace(/&#39;/g, "&apos;");
}

function absoluteUrl(req, pathname) {
  return `${originFor(req)}${pathname}`;
}

function safeBackTo(value) {
  if (typeof value !== "string" || !/^\/blogs(?:\?|$)/.test(value) || value.startsWith("//")) return "/blogs";
  return value;
}

function fallbackNewsImage() {
  try {
    const file = fs.readdirSync(path.join(buildDirectory, "static", "media")).find((name) => /^world\..+\.svg$/.test(name));
    return file ? `/static/media/${file}` : "";
  } catch {
    return "";
  }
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

function postSummary(post) {
  const text = String(post.excerpt || post.body || "").trim();
  return text.length > 180 ? `${text.slice(0, 177).trimEnd()}...` : text;
}

function pageLinks(page, pages, params) {
  const link = (target, label, disabled) => {
    const next = new URLSearchParams(params);
    if (target > 1) next.set("page", String(target)); else next.delete("page");
    return `<a class="pagination-link${disabled ? " is-disabled" : ""}"${disabled ? ' aria-disabled="true"' : ` href="/blogs?${escapeHtml(next.toString())}"`}>${label}</a>`;
  };
  return `<nav class="pagination" aria-label="Story pages">${link(page - 1, "Previous", page <= 1)}<span>Page ${page} of ${Math.max(pages, 1)}</span>${link(page + 1, "Next", page >= pages)}</nav>`;
}

app.get("/robots.txt", (req, res) => {
  res.type("text/plain").send(`User-agent: *\nAllow: /\nSitemap: ${absoluteUrl(req, "/sitemap.xml")}\n`);
});

app.get("/sitemap.xml", async (req, res) => {
  try {
    const locations = [absoluteUrl(req, "/"), absoluteUrl(req, "/blogs")];
    for (let page = 1; page <= 1000; page += 1) {
      const result = await apiJson(`/api/posts?limit=50&page=${page}`);
      const posts = result.posts || [];
      for (const post of posts) {
        const slug = post.slug || post.id;
        if (slug) locations.push(absoluteUrl(req, `/blogs/${encodeURIComponent(slug)}`));
      }
      if (!posts.length || page >= Number(result.pages || 1)) break;
    }
    const entries = locations.map((location) => `<url><loc>${xmlEscape(location)}</loc></url>`).join("");
    return res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries}</urlset>`);
  } catch (error) {
    console.error("Sitemap data unavailable:", error.message);
    return res.status(503).type("text/plain").send("Sitemap is temporarily unavailable.");
  }
});

app.get("/", async (req, res) => {
  const categories = ["all", "politics", "ai", "cybersecurity", "markets"];
  const selectedCategory = categories.includes(String(req.query.category || "").toLowerCase()) ? String(req.query.category || "all").toLowerCase() : "all";
  const newsParams = new URLSearchParams({ limit: "12" });
  if (selectedCategory !== "all") newsParams.set("category", selectedCategory);
  const [newsResult, postsResult] = await Promise.allSettled([
    apiJson(`/api/news?${newsParams.toString()}`),
    apiJson(`/api/posts?limit=3&page=${Math.max(1, Number.parseInt(req.query.storiesPage, 10) || 1)}`),
  ]);
  const articles = newsResult.status === "fulfilled" ? newsResult.value.articles || [] : [];
  const posts = postsResult.status === "fulfilled" ? postsResult.value.posts || [] : [];
  if (newsResult.status === "rejected") console.error("Homepage headlines unavailable:", newsResult.reason.message);
  if (postsResult.status === "rejected") console.error("Homepage stories unavailable:", postsResult.reason.message);
  const renderNewsCard = (article, featured = false) => {
    const imageUrl = article.imageUrl || fallbackNewsImage();
    const image = imageUrl ? `<img class="news-card-image${article.imageUrl ? "" : " news-card-image--illustration"}" src="${escapeHtml(imageUrl)}" alt="" loading="lazy" />` : "";
    let link = "#top-stories";
    try {
      const parsedLink = new URL(article.link);
      if (["http:", "https:"].includes(parsedLink.protocol)) link = parsedLink.href;
    } catch {}
    const published = article.publishedAt && !Number.isNaN(new Date(article.publishedAt).getTime()) ? new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(article.publishedAt)) : "Latest";
    return `<article class="news-card${featured ? " news-card--featured" : ""}">${image}<div class="news-card-content"><div class="news-card-meta"><span>${escapeHtml(article.source)}</span><time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(published)}</time></div><h3><a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.title)}</a></h3>${article.description ? `<p>${escapeHtml(article.description)}</p>` : ""}<a class="read-story" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">Read at source &rarr;</a></div></article>`;
  };
  const lead = articles[0] ? renderNewsCard(articles[0], true) : `<div class="lead-placeholder"><p class="eyebrow">SOURCE FEED</p><h2>${newsResult.status === "rejected" ? "Headlines are temporarily unavailable." : "No fresh headlines are available right now."}</h2><p>Headlines appear after the background worker checks configured sources.</p></div>`;
  const cards = articles.slice(1).map((article) => renderNewsCard(article)).join("");
  const storyCards = posts.map((post) => {
    const url = `/blogs/${encodeURIComponent(post.slug || post.id)}`;
    return `<article class="writer-story-card"><p class="eyebrow">${escapeHtml(post.category)}</p><h3><a href="${escapeHtml(url)}">${escapeHtml(post.title)}</a></h3><p>${escapeHtml(postSummary(post))}</p><a class="writer-story-read" href="${escapeHtml(url)}">Read story &rarr;</a></article>`;
  }).join("");
  const storiesPage = Math.max(1, Number.parseInt(req.query.storiesPage, 10) || 1);
  const storiesPages = Math.max(1, Number(postsResult.status === "fulfilled" ? postsResult.value.pages || 1 : 1));
  const storiesPageLink = (target, label, disabled) => {
    const params = new URLSearchParams(req.query);
    if (target > 1) params.set("storiesPage", String(target)); else params.delete("storiesPage");
    return `<a class="pagination-link${disabled ? " is-disabled" : ""}"${disabled ? ' aria-disabled="true"' : ` href="/?${escapeHtml(params.toString())}#writer-stories-title"`}>${label}</a>`;
  };
  const storiesPagination = storiesPages > 1
    ? `<nav class="pagination" aria-label="Homepage story pages">${storiesPageLink(storiesPage - 1, "Previous", storiesPage <= 1)}<span>Page ${storiesPage} of ${storiesPages}</span>${storiesPageLink(storiesPage + 1, "Next", storiesPage >= storiesPages)}</nav>`
    : "";
  const markup = `<main class="news-home"><header class="news-toolbar"><div><p class="eyebrow">YOUR DAILY GLOBAL BRIEFING</p><h1 class="news-tagline">News that moves the world.</h1><p class="toolbar-copy">AI, international markets and the stories shaping today.</p></div><form class="language-control" method="get" action="/"><label for="home-category">Category</label><select id="home-category" name="category" onchange="this.form.submit()">${[["all", "All topics"], ["politics", "Politics"], ["ai", "AI"], ["cybersecurity", "Cybersecurity"], ["markets", "Markets"]].map(([id, title]) => `<option value="${id}"${selectedCategory === id ? " selected" : ""}>${title}</option>`).join("")}</select><noscript><button type="submit">Apply</button></noscript></form></header><div class="breaking-strip"><span class="breaking-label">THE BRIEF</span><span>Recent stories from configured GDELT and publisher RSS sources</span></div><section class="lead-section" id="top-stories"><div class="section-heading"><div><p class="eyebrow">EDITOR'S PICK</p><h2>Top story</h2></div><span class="section-kicker">GLOBAL / TODAY</span></div>${lead}</section><section class="home-latest-stories"><div class="section-heading"><div><p class="eyebrow">LATEST HEADLINES</p><h2>Latest news</h2></div><a href="#top-stories">Back to top &uarr;</a></div>${cards ? `<div class="news-grid">${cards}</div>` : `<p class="feed-notice">${articles.length ? "No more fresh headlines found." : "No fresh headlines are available right now."}</p>`}</section><section class="home-writer-stories" id="writer-stories-title"><div class="section-heading"><div><p class="eyebrow">DOJO JOURNAL</p><h2>Latest stories</h2></div><a href="/blogs">All stories &rarr;</a></div><div class="writer-story-grid">${storyCards || "<p>No stories published yet.</p>"}</div>${storiesPagination}</section><footer class="news-footer"><span>DOJO NEWS</span><span>Headlines link to their original publishers.</span></footer></main>`;
  const canonical = originFor(req);
  return sendPage(req, res, {
    title: "Global Headlines",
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
  let result = { posts: [], categories: [], page: Number(params.get("page")), pages: 1 };
  try {
    result = await apiJson(`/api/posts?${params.toString()}`);
  } catch (error) {
    console.error("Story list prerender data unavailable:", error.message);
  }
  const cards = (result.posts || []).map((post) => {
    const url = `/blogs/${encodeURIComponent(post.slug || post.id)}`;
    const query = new URLSearchParams(req.query);
    query.delete("page");
    const backTo = `/blogs${query.size ? `?${query.toString()}` : ""}`;
    const metadata = post.modelMetadata?.provider ? `<span class="model-meta-chip">${escapeHtml(post.modelMetadata.provider)}${post.modelMetadata.model ? ` &middot; ${escapeHtml(post.modelMetadata.model)}` : ""}</span>` : "";
    return `<article class="blog-preview"><a href="${escapeHtml(url)}?backTo=${encodeURIComponent(backTo)}"><p class="blog-author">Written by ${escapeHtml(post.author)}</p>${post.aiGenerated ? `<div class="ai-article-meta"><p class="ai-generated-label">AI-generated article</p>${metadata}</div>` : ""}<h3>${escapeHtml(post.title)}</h3><p class="post-category">${escapeHtml(post.category)}</p>${postSummary(post) ? `<p class="blog-excerpt">${escapeHtml(postSummary(post))}</p>` : ""}<span class="blog-read-more">Read story &rarr;</span></a></article>`;
  }).join("");
  const selectedCategory = req.query.category || "";
  const search = typeof req.query.q === "string" ? req.query.q : "";
  const categoryOptions = (result.categories || []).map((category) => `<option value="${escapeHtml(category)}"${category.toLowerCase() === String(selectedCategory).toLowerCase() ? " selected" : ""}>${escapeHtml(category)}</option>`).join("");
  const clear = search || selectedCategory ? `<a class="filter-clear" href="/blogs">Clear filters</a>` : "";
  const pagination = (result.posts || []).length ? pageLinks(Number(result.page || params.get("page")), Number(result.pages || 1), req.query) : "";
  const markup = `<main class="blog-index"><header class="blog-index-header"><p class="eyebrow">DOJO JOURNAL</p><h1>Stories from our writers</h1><p>Ideas, perspectives, and stories from the Dojo community.</p></header><form class="post-filters" method="get" action="/blogs"><label for="post-search">Search stories</label><input id="post-search" name="q" type="search" value="${escapeHtml(search)}" placeholder="Title, excerpt, or tag" /><label for="post-category">Category</label><select id="post-category" name="category"><option value="">All categories</option>${categoryOptions}</select><button type="submit">Search</button>${clear}</form><section class="blog-list" aria-labelledby="blog-list-title"><h2 class="blog-list-title" id="blog-list-title">Latest stories</h2>${cards || `<div class="blog-empty-state"><h2>${search || selectedCategory ? "No matching stories" : "No stories published yet"}</h2><p>${search || selectedCategory ? "Try changing or clearing your filters." : "Sign in to share the first story with the community."}</p>${clear}</div>`}${pagination}</section></main>`;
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
  const sources = (post.sources || []).map((source) => `<li><a href="${escapeHtml(safeExternalUrl(source.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.publisher)}: ${escapeHtml(source.headline)}</a></li>`).join("");
  const metadata = post.modelMetadata?.provider ? `<span class="model-meta-chip">Generated with ${escapeHtml(post.modelMetadata.provider)}${post.modelMetadata.model ? ` &middot; ${escapeHtml(post.modelMetadata.model)}` : ""}</span>` : "";
  const tags = Array.isArray(post.tags) && post.tags.length ? `<p class="post-tags">Tags: ${post.tags.map(escapeHtml).join(", ")}</p>` : "";
  const markup = `<main class="blog-details"><article><a class="back-link" href="${escapeHtml(safeBackTo(req.query.backTo))}">Back to stories</a>${image ? `<img class="post-cover" src="${escapeHtml(image)}" alt="" />` : ""}<p class="post-category">${escapeHtml(post.category)}</p>${post.aiGenerated ? `<div class="ai-article-meta"><p class="ai-generated-label">AI-generated article</p>${metadata}</div>` : ""}<h1>${escapeHtml(post.title)}</h1><p class="blog-author">Written by ${escapeHtml(post.author)}</p>${post.publishedAt ? `<time datetime="${escapeHtml(post.publishedAt)}">${escapeHtml(new Date(post.publishedAt).toLocaleDateString())}</time>` : ""}${post.excerpt ? `<p class="post-lead">${escapeHtml(post.excerpt)}</p>` : ""}<div class="post-body">${markdownHtml(post.body)}</div>${sources ? `<aside class="source-links"><h2>Supporting sources</h2><ul>${sources}</ul></aside>` : ""}${tags}</article></main>`;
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
