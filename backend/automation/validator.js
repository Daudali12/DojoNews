const prohibited = [
  /\bbuy now\b/i,
  /\bsell immediately\b/i,
  /\bguaranteed profit\b/i,
  /\bexploit code\b/i,
];

const stopWords = new Set((
  "about after again against all also among an and any are around as at be been before " +
  "being between both but by can could did do does for from had has have he her here " +
  "his how i if in into is it its may more most must new no nor not of on one only or " +
  "other our out over said same she should since so some such than that the their them " +
  "then there these they this those through to under up was we were what when where " +
  "which while who will with would you your according source sources article articles story stories news"
).split(/\s+/));

function words(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !stopWords.has(word));
}

function shingles(value, size = 4) {
  const tokens = words(value);
  const result = new Set();
  for (let index = 0; index <= tokens.length - size; index += 1) {
    result.add(tokens.slice(index, index + size).join(" "));
  }
  return result;
}

function overlapRatio(left, right) {
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  for (const value of left) if (right.has(value)) overlap += 1;
  return overlap / Math.min(left.size, right.size);
}

function itemId(item) {
  return item?._id?.toString?.() || String(item?._id || "");
}

function selectedItems(draft, items) {
  const ids = new Set(draft.sourceItemIds);
  return items.filter((item) => ids.has(itemId(item)));
}

function extractClaims(body) {
  return String(body || "")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.replace(/^\s{0,3}(?:#{1,6}|[-*+]\s*)\s*/, "").trim())
    .filter((sentence) => words(sentence).length >= 7);
}

function hasAttribution(sentence, item) {
  const publisher = String(item.publisher || "").trim();
  if (!publisher) return false;
  const escaped = publisher.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(sentence) &&
    /\b(said|says|reported|according to|announced|stated|confirmed|told|wrote|found|estimates?)\b/i.test(sentence);
}

function supportedClaim(sentence, sources) {
  const claimTokens = new Set(words(sentence));
  if (claimTokens.size < 5) return false;
  return sources.some((item) => {
    const sourceTokens = new Set(words(`${item.headline} ${item.excerpt}`));
    let overlap = 0;
    for (const token of claimTokens) if (sourceTokens.has(token)) overlap += 1;
    return overlap / claimTokens.size >= 0.28 && overlap >= 4;
  });
}

function hasUnsupportedNumbers(sentence, sources) {
  const numbers = String(sentence).match(/\b\d+(?:[.,]\d+)*(?:%| percent| billion| million| trillion)?\b/gi) || [];
  if (!numbers.length) return false;
  const sourceNumbers = new Set(sources.flatMap((item) =>
    (`${item.headline || ""} ${item.excerpt || ""}`.match(/\b\d+(?:[.,]\d+)*(?:%| percent| billion| million| trillion)?\b/gi) || [])
      .map((value) => value.toLowerCase().replace(/\s+/g, ""))
  ));
  return numbers.some((value) => !sourceNumbers.has(value.toLowerCase().replace(/\s+/g, "")));
}

function hasConflictingNumbers(sources) {
  const claimsBySubject = new Map();
  for (const item of sources) {
    const text = `${item.headline || ""} ${item.excerpt || ""}`;
    const numbers = text.match(/\b\d+(?:[.,]\d+)*(?:%| percent| billion| million| trillion)?\b/gi) || [];
    const subject = words(item.headline).slice(0, 5).join(" ");
    if (!subject || !numbers.length) continue;
    const normalized = new Set(numbers.map((value) => value.toLowerCase().replace(/\s+/g, "")));
    if (!claimsBySubject.has(subject)) claimsBySubject.set(subject, new Set());
    for (const number of normalized) claimsBySubject.get(subject).add(number);
  }
  return Array.from(claimsBySubject.values()).some((values) => values.size > 1);
}

function hasConflictingClaims(sources) {
  for (let leftIndex = 0; leftIndex < sources.length; leftIndex += 1) {
    const left = sources[leftIndex];
    const leftText = `${left.headline || ""} ${left.excerpt || ""}`;
    for (let rightIndex = leftIndex + 1; rightIndex < sources.length; rightIndex += 1) {
      const right = sources[rightIndex];
      const rightText = `${right.headline || ""} ${right.excerpt || ""}`;
      const similarity = overlapRatio(shingles(leftText), shingles(rightText));
      if (similarity < 0.3) continue;
      const contradiction = /\b(?:rose|increased|grew|gained|up|approved|passed|won|confirmed|yes)\b/i.test(leftText) &&
        /\b(?:fell|decreased|declined|lost|down|rejected|failed|denied|no)\b/i.test(rightText) ||
        /\b(?:fell|decreased|declined|lost|down|rejected|failed|denied|no)\b/i.test(leftText) &&
        /\b(?:rose|increased|grew|gained|up|approved|passed|won|confirmed|yes)\b/i.test(rightText);
      if (contradiction) return true;
    }
  }
  return false;
}

function categoryError(draft, story, sources) {
  const text = `${draft.title}\n${draft.excerpt}\n${draft.body}`;
  if (story.category === "politics") {
    const factualClaims = extractClaims(draft.body);
    if (factualClaims.length < 2) return "Political drafts need at least two source-supported factual claims.";
    const unattributed = factualClaims.filter((sentence) => !sources.some((item) => hasAttribution(sentence, item)));
    if (unattributed.length) return "Political claims must attribute reported facts to a named source.";
    if (/\b(allegedly|allegation|accused|claims? that)\b/i.test(text) && !/\b(allegedly|allegation|accused|claims? that|according to)\b/i.test(text)) {
      return "Political allegations need clear attribution.";
    }
  }
  if (story.category === "markets") {
    const marketContext = /\b(stock market|stocks?|shares?|equities|indices|indexes|index|exchange|bonds?|yields?|currencies|forex|bitcoin|cryptocurrency|commodit(?:y|ies)|crude oil|gold|interest rate|benchmark rate|inflation|central bank|company earnings)\b/i;
    const sourceText = sources.map((item) => `${item.headline || ""} ${item.excerpt || ""}`).join(" ");
    if (!marketContext.test(text) || !marketContext.test(sourceText)) {
      return "Market drafts must identify a market, asset, company, index, or policy rate supported by the sources.";
    }
    if (!/\b(today|yesterday|on monday|on tuesday|on wednesday|on thursday|on friday|on saturday|on sunday|\d{4}-\d{2}-\d{2}|\bQ[1-4]\b|\b\d+\s*(?:hour|day|week|month|quarter|year)s?\b)/i.test(text)) {
      return "Market drafts must identify the reporting period.";
    }
    if (/\b(buy|sell|hold|invest|investment advice|price target)\b/i.test(text) && !/\b(no|not|without|does not|do not|avoid|never)\s+(?:\w+\s+){0,2}(buy|sell|hold|invest|investment advice|price target)\b/i.test(text)) {
      return "Market drafts must not give investment recommendations.";
    }
  }
  if (story.category === "cybersecurity") {
    if (!/\b(patch|update|fix|mitigation|mitigate|disable|workaround|upgrade|revoke|advisory|no fix is available)\b/i.test(text)) {
      return "Cybersecurity drafts must mention a supported mitigation or state that no fix is available.";
    }
    if (/\b(exploit|payload|shellcode|weaponiz|bypass|command execution)\b/i.test(text) &&
        !/\b(no exploit|not exploit|without exploit|avoid exploit|exploit instructions are omitted)\b/i.test(text)) {
      return "Cybersecurity drafts contain exploit-oriented detail.";
    }
  }
  if (story.category === "ai" && !/\b(ai|artificial intelligence|machine learning|model|algorithm|chip|semiconductor)\b/i.test(text)) {
    return "AI drafts must stay focused on artificial intelligence or related technology.";
  }
  return null;
}

function validateDraft(draft, story, items, now = new Date()) {
  if (!draft || typeof draft !== "object") return "The model returned no draft.";
  if (!story || !Array.isArray(items) || !items.length) return "The draft has no eligible source material.";
  const stringFields = ["title", "excerpt", "body", "category"];
  if (stringFields.some((field) => typeof draft[field] !== "string")) return "The draft is missing required structured fields.";
  if (!draft.title.trim() || draft.title.length > 180) return "The draft title is missing or too long.";
  if (!draft.excerpt.trim() || draft.excerpt.length > 400) return "The draft excerpt is missing or too long.";
  if (!draft.body.trim() || draft.body.length > 50000) return "The draft body is missing or too long.";
  if (draft.category !== story.category) return "The draft category does not match the story category.";
  if (!Array.isArray(draft.tags) || draft.tags.length > 10 || draft.tags.some((tag) => typeof tag !== "string")) return "The draft tags are invalid.";
  if (!Array.isArray(draft.sourceItemIds) || !draft.sourceItemIds.length) return "The draft has no supporting source items.";

  const allowedIds = new Set(items.map(itemId));
  if (draft.sourceItemIds.length > items.length || draft.sourceItemIds.some((id) => typeof id !== "string" || !allowedIds.has(id))) {
    return "The draft references unknown or unsupported source items.";
  }
  const sources = selectedItems(draft, items);
  const freshSources = sources.filter((item) => {
    const publishedAt = new Date(item.publishedAt).getTime();
    return Number.isFinite(publishedAt) && publishedAt >= now.getTime() - 24 * 60 * 60 * 1000 && publishedAt <= now.getTime();
  });
  if (!freshSources.length) return "The supporting story is outside the 24-hour freshness window.";

  const text = `${draft.title}\n${draft.excerpt}\n${draft.body}`;
  if (prohibited.some((pattern) => pattern.test(text))) return "The draft contains prohibited market or cybersecurity instructions.";

  const sourceText = sources.map((item) => `${item.headline || ""} ${item.excerpt || ""}`).join(" ");
  const sourceTokens = new Set(words(sourceText));
  const draftTokens = words(`${draft.title} ${draft.excerpt} ${draft.body}`);
  const linkedTokens = new Set(draftTokens.filter((word) => sourceTokens.has(word)));
  const uniqueKeyTokens = new Set(draftTokens.filter((word) => word.length >= 5));
  const overlap = uniqueKeyTokens.size ? Array.from(uniqueKeyTokens).filter((word) => sourceTokens.has(word)).length / uniqueKeyTokens.size : 0;
  if (linkedTokens.size < 8 || overlap < 0.18) return "The draft lacks sufficient evidence linkage to its cited source material.";

  const draftShingles = shingles(`${draft.title} ${draft.excerpt} ${draft.body}`);
  const sourceShingles = shingles(sourceText);
  if (overlapRatio(draftShingles, sourceShingles) >= 0.7) return "The draft is too similar to source wording and needs original phrasing.";

  const claims = extractClaims(draft.body);
  if (claims.length < 2) return "The draft needs at least two substantive, source-checkable statements.";
  if (claims.some((sentence) => hasUnsupportedNumbers(sentence, sources))) {
    return "The draft includes a number or statistic that does not appear in its cited sources.";
  }
  if (claims.some((sentence) => !supportedClaim(sentence, sources))) {
    return "The draft includes claims that are not sufficiently supported by its cited sources.";
  }
  if (sources.length > 1 && (hasConflictingNumbers(sources) || hasConflictingClaims(sources))) {
    return "Supporting sources contain conflicting claims; keep this story private for review.";
  }
  if (story.category === "politics" && sources.some((item) => /\b(allegedly|allegation|accused|claims? that)\b/i.test(`${item.headline} ${item.excerpt}`))) {
    const attributedClaims = claims.filter((sentence) => sources.some((item) => hasAttribution(sentence, item)));
    if (!attributedClaims.some((sentence) => /\b(allegedly|allegation|accused|claims? that|according to)\b/i.test(sentence))) {
      return "Political allegations must be presented as attributed claims, not established facts.";
    }
  }
  return categoryError(draft, story, sources);
}

module.exports = { validateDraft };
