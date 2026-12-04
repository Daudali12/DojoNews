const mongoose = require("mongoose");

const sourceReferenceSchema = new mongoose.Schema(
  {
    sourceId: { type: mongoose.Schema.Types.ObjectId, ref: "Source", required: true },
    providerId: { type: String, default: "" },
    sourceUrl: { type: String, required: true },
    publisher: { type: String, default: "" },
    excerpt: { type: String, maxlength: 20000, default: "" },
  },
  { _id: false }
);

const newsItemSchema = new mongoose.Schema(
  {
    sourceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Source",
      required: true,
      index: true,
    },
    sourceIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Source" }],
      default: [],
    },
    providerId: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    canonicalUrl: {
      type: String,
      required: true,
      unique: true,
      maxlength: 2048,
    },
    sourceUrl: {
      type: String,
      required: true,
      maxlength: 2048,
    },
    headline: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    publisher: {
      type: String,
      trim: true,
      maxlength: 200,
      default: "",
    },
    publishedAt: {
      type: Date,
      required: true,
      index: true,
    },
    ingestedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    excerpt: {
      type: String,
      maxlength: 20000,
      default: "",
    },
    category: {
      type: String,
      enum: ["politics", "ai", "cybersecurity", "markets"],
      required: true,
      index: true,
    },
    supportingSources: {
      type: [sourceReferenceSchema],
      default: [],
    },
    storyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Story",
      default: null,
      index: true,
    },
  },
  { timestamps: true, versionKey: false }
);

newsItemSchema.index(
  { sourceId: 1, providerId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerId: { $type: "string", $gt: "" } },
  }
);
newsItemSchema.index({ category: 1, publishedAt: -1 });

module.exports = mongoose.model("NewsItem", newsItemSchema);
