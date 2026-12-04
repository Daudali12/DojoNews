const mongoose = require("mongoose");

const postRevisionSchema = new mongoose.Schema(
  {
    postId: {
      type: String,
      required: true,
      index: true,
    },
    version: {
      type: Number,
      required: true,
    },
    title: {
      type: String,
      trim: true,
      maxlength: 180,
    },
    excerpt: {
      type: String,
      trim: true,
      maxlength: 400,
    },
    body: {
      type: String,
      maxlength: 50000,
    },
    category: {
      type: String,
      trim: true,
      maxlength: 60,
    },
    tags: {
      type: [String],
      default: [],
    },
    cover: {
      type: String,
      trim: true,
      maxlength: 2048,
    },
    createdBy: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ["draft", "published"],
      default: "draft",
      required: true,
    },
    sourceIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "NewsItem" }],
      default: [],
    },
    modelMetadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

postRevisionSchema.index({ postId: 1, version: 1 }, { unique: true });

module.exports = mongoose.model("PostRevision", postRevisionSchema);
