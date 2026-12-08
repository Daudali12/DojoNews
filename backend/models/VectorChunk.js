const mongoose = require("mongoose");

const vectorChunkSchema = new mongoose.Schema(
  {
    workspaceId: { type: String, required: true },
    ownerId: { type: String, default: null },
    visibility: { type: String, enum: ["private", "public"], required: true },
    sourceType: {
      type: String,
      enum: ["blog", "news_item", "workspace_item"],
      required: true,
    },
    sourceId: { type: String, required: true },
    chunkIndex: { type: Number, min: 0, required: true },
    title: { type: String, trim: true, maxlength: 500, default: "" },
    text: { type: String, required: true, maxlength: 2000 },
    embedding: {
      type: [Number],
      default: [],
      validate: {
        validator: (embedding) => embedding.length === 0 || embedding.length === 768,
        message: "Vector embeddings must contain exactly 768 dimensions.",
      },
    },
    embeddingModel: { type: String, trim: true, maxlength: 120, default: "" },
    contentHash: { type: String, required: true, maxlength: 64 },
  },
  { timestamps: true, versionKey: false }
);

vectorChunkSchema.index(
  { workspaceId: 1, sourceType: 1, sourceId: 1, chunkIndex: 1 },
  { unique: true }
);
vectorChunkSchema.index({ title: "text", text: "text" });

module.exports = mongoose.model("VectorChunk", vectorChunkSchema);
