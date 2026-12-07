const TRACKING_PARAMETERS = new Set([
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "source",
]);
const CATEGORY_TERMS = {
  politics: /\b(election|government|parliament|president|minister|policy|politic|vote|court|senate)\b/i,
  ai: /\b(ai|artificial intelligence|machine learning|robot|llm|semiconductor|chip)\b/i,
  cybersecurity: /\b(cyber|ransomware|malware|security|vulnerability|hacker|data leak)\b/i,
  markets: /\b(stock|market|shares|economy|inflation|interest rate|trade|finance|bank|business)\b/i,
};

function canonicalizeUrl(value) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Story URL must use HTTP or HTTPS.");
  }
  url.hash = "";
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  for (const key of Array.from(url.searchParams.keys())) {
    if (/^utm_/i.test(key) || TRACKING_PARAMETERS.has(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();
  if (url.pathname.length > 1) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }
  const canonicalUrl = url.toString();
  if (canonicalUrl.length > 2048) {
    throw new Error("Story URL exceeds the supported length.");
  }
  return canonicalUrl;
}

function normalizeHeadline(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function headlineSimilarity(left, right) {
  const leftWords = new Set(normalizeHeadline(left).split(" ").filter(Boolean));
  const rightWords = new Set(normalizeHeadline(right).split(" ").filter(Boolean));
  if (!leftWords.size || !rightWords.size) {
    return 0;
  }
  let intersection = 0;
  for (const word of leftWords) {
    if (rightWords.has(word)) {
      intersection += 1;
    }
  }
  return intersection / (leftWords.size + rightWords.size - intersection);
}

function isFreshPublication(value, now = new Date(), windowHours = 24) {
  const publishedAt = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(publishedAt.getTime())) {
    return false;
  }
  const ageMs = now.getTime() - publishedAt.getTime();
  return ageMs >= 0 && ageMs <= windowHours * 60 * 60 * 1000;
}

function hasReliableTimestamp(value) {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime());
  }
  return (
    typeof value === "string" &&
    /(?:Z|[+-]\d{2}:?\d{2}|GMT|UTC)$/i.test(value.trim())
  );
}

function classifyCategory(text, allowedCategories = Object.keys(CATEGORY_TERMS)) {
  const scored = allowedCategories
    .map((category) => {
      const pattern = CATEGORY_TERMS[category];
      if (!pattern) return { category, count: 0 };
      const globalPattern = new RegExp(pattern.source, `${pattern.flags.replace(/g/g, "")}g`);
      const matches = String(text || "").match(globalPattern);
      return { category, count: matches ? matches.length : 0 };
    })
    .filter((entry) => entry.count > 0)
    .sort((left, right) => right.count - left.count);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[0].count === scored[1].count) return null;
  return scored[0].category;
}

function stripHtml(value) {
  return String(value || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20000);
}

module.exports = {
  canonicalizeUrl,
  classifyCategory,
  hasReliableTimestamp,
  headlineSimilarity,
  isFreshPublication,
  normalizeHeadline,
  stripHtml,
};
