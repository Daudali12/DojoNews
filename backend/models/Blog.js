const mongoose = require("mongoose");

const publishedContentSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, maxlength: 180 },
    excerpt: { type: String, trim: true, maxlength: 400 },
    body: { type: String, maxlength: 50000 },
    category: { type: String, trim: true, maxlength: 60 },
    tags: { type: [String], default: [] },
    cover: { type: String, trim: true, maxlength: 2048 },
  },
  { _id: false }
);

const blogSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      default: () => new mongoose.Types.ObjectId().toString(),
    },
    title: {
      type: String,
      trim: true,
      maxlength: 180,
    },
    body: {
      type: String,
      maxlength: 50000,
    },
    author: {
      type: String,
      required: true,
      trim: true,
    },
    authorId: {
      type: String,
      default: null,
      index: true,
    },
    slug: {
      type: String,
      trim: true,
      lowercase: true,
    },
    excerpt: {
      type: String,
      trim: true,
      maxlength: 400,
      default: "",
    },
    category: {
      type: String,
      trim: true,
      maxlength: 60,
      default: "uncategorized",
    },
    tags: {
      type: [String],
      default: [],
    },
    cover: {
      type: String,
      trim: true,
      maxlength: 2048,
      default: "",
    },
    status: {
      type: String,
      enum: ["draft", "published", "archived"],
      default: "published",
      required: true,
      index: true,
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    draftRevisionId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    publishedRevisionId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    publishedContent: {
      type: publishedContentSchema,
      default: undefined,
    },
    revisionCounter: {
      type: Number,
      default: 0,
    },
    storyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Story",
      default: null,
    },
    sourceIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Source" }],
      default: [],
    },
    origin: {
      type: String,
      enum: ["writer", "automated"],
      default: "writer",
      index: true,
    },
    validationResult: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

blogSchema.index({ slug: 1 }, { unique: true, sparse: true });
blogSchema.index({ status: 1, publishedAt: -1, createdAt: -1 });
blogSchema.index(
  { storyId: 1 },
  { unique: true, partialFilterExpression: { storyId: { $type: "objectId" } } }
);

module.exports = mongoose.model("Blog", blogSchema);
