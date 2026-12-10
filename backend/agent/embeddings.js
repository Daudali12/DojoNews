const crypto = require("node:crypto");
const { fetchWithGeminiFailover, getGeminiApiKeys } = require("./gemini-client");

const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001";
const EMBEDDING_DIMENSIONS = 768;

function contentHash(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function splitIntoChunks(value, maxLength = 1800, overlap = 180) {
  const text = String(value || "").trim();
  if (!text) return [];
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxLength, text.length);
    if (end < text.length) {
      const boundary = text.lastIndexOf(" ", end);
      if (boundary > start + Math.floor(maxLength / 2)) end = boundary;
    }
    chunks.push(text.slice(start, end).trim());
    if (end >= text.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks.filter(Boolean);
}

async function embedText(text, { task = "RETRIEVAL_QUERY", apiKey, model, providerConfig = {} } = {}) {
  const keys = getGeminiApiKeys(providerConfig);
  if (keys.length === 0) throw new Error("GEMINI_API_KEY or GEMINI_API_KEYS is required to create vector embeddings.");
  const embeddingModel = model || process.env.GEMINI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;

  const { response, usedKeyIndex, maskedKey } = await fetchWithGeminiFailover(
    (key) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(embeddingModel)}:embedContent?key=${encodeURIComponent(key)}`,
    () => ({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: `models/${embeddingModel}`,
        content: { parts: [{ text }] },
        taskType: task,
        outputDimensionality: EMBEDDING_DIMENSIONS,
      }),
      signal: AbortSignal.timeout(20000),
    })
  );

  console.log(`[Embeddings] Successfully embedded text using Gemini key #${usedKeyIndex} (${maskedKey}).`);
  const result = await response.json();
  const values = result.embedding?.values;
  if (
    !Array.isArray(values) ||
    values.length !== EMBEDDING_DIMENSIONS ||
    values.some((value) => !Number.isFinite(value))
  ) {
    const error = new Error("Gemini returned an invalid vector embedding.");
    error.permanent = true;
    throw error;
  }
  return { embedding: values, model: embeddingModel };
}

async function upsertVectorDocument(VectorChunkModel, {
  workspaceId,
  ownerId = null,
  visibility,
  sourceType,
  sourceId,
  title,
  text,
}) {
  const chunks = splitIntoChunks(`title: ${title || "none"} | text: ${text}`);
  const operations = [];
  for (const [chunkIndex, chunk] of chunks.entries()) {
    let embedding = [];
    let embeddingModel = "";
    if (process.env.GEMINI_API_KEY && (process.env.AI_PROVIDER || "stub") === "gemini") {
      const result = await embedText(chunk, { task: "RETRIEVAL_DOCUMENT" });
      embedding = result.embedding;
      embeddingModel = result.model;
    }
    operations.push({
      updateOne: {
        filter: { workspaceId, sourceType, sourceId, chunkIndex },
        update: {
          $set: {
            ownerId,
            visibility,
            title: title || "",
            text: chunk,
            embedding,
            embeddingModel,
            contentHash: contentHash(chunk),
          },
          $setOnInsert: { workspaceId, sourceType, sourceId, chunkIndex },
        },
        upsert: true,
      },
    });
  }
  if (operations.length) await VectorChunkModel.bulkWrite(operations, { ordered: true });
  await VectorChunkModel.deleteMany({
    workspaceId,
    sourceType,
    sourceId,
    chunkIndex: { $gte: chunks.length },
  });
}

module.exports = {
  DEFAULT_EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
  contentHash,
  embedText,
  splitIntoChunks,
  upsertVectorDocument,
};
