const prohibited = [
  /\bbuy now\b/i,
  /\bsell immediately\b/i,
  /\bguaranteed profit\b/i,
  /\bexploit code\b/i,
];

function validateDraft(draft, story, items, now = new Date()) {
  if (!draft || typeof draft !== "object") {
    return "The model returned no draft.";
  }
  const stringFields = ["title", "excerpt", "body", "category"];
  if (stringFields.some((field) => typeof draft[field] !== "string")) {
    return "The draft is missing required structured fields.";
  }
  if (!draft.title.trim() || draft.title.length > 180) {
    return "The draft title is missing or too long.";
  }
  if (!draft.excerpt.trim() || draft.excerpt.length > 400) {
    return "The draft excerpt is missing or too long.";
  }
  if (!draft.body.trim() || draft.body.length > 50000) {
    return "The draft body is missing or too long.";
  }
  if (draft.category !== story.category) {
    return "The draft category does not match the story category.";
  }
  if (!Array.isArray(draft.tags) || draft.tags.length > 10) {
    return "The draft tags are invalid.";
  }
  if (!Array.isArray(draft.sourceItemIds) || draft.sourceItemIds.length === 0) {
    return "The draft has no supporting source items.";
  }
  const allowedIds = new Set(items.map((item) => item._id.toString()));
  if (
    draft.sourceItemIds.length > items.length ||
    draft.sourceItemIds.some((id) => typeof id !== "string" || !allowedIds.has(id))
  ) {
    return "The draft references unknown or unsupported source items.";
  }
  const text = `${draft.title}\n${draft.excerpt}\n${draft.body}`;
  if (prohibited.some((pattern) => pattern.test(text))) {
    return "The draft contains prohibited market or cybersecurity instructions.";
  }
  const sourceText = items
    .map((item) => `${item.headline} ${item.excerpt}`)
    .join(" ")
    .toLowerCase();
  if (
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .split(/\s+/)
      .filter((word) => word.length > 7)
      .filter((word) => sourceText.includes(word)).length < 3
  ) {
    return "The draft lacks sufficient evidence linkage to source material.";
  }
  if (
    items.every(
      (item) =>
        item.publishedAt.getTime() < now.getTime() - 24 * 60 * 60 * 1000 ||
        item.publishedAt.getTime() > now.getTime()
    )
  ) {
    return "The supporting story is outside the 24-hour freshness window.";
  }
  return null;
}

module.exports = { validateDraft };
