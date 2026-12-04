const mongoose = require("mongoose");

const storySchema = new mongoose.Schema(
  {
    normalizedTopic: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
      index: true,
    },
    dedupeKey: {
      type: String,
      required: true,
      unique: true,
      maxlength: 128,
    },
    category: {
      type: String,
      enum: ["politics", "ai", "cybersecurity", "markets"],
      required: true,
      index: true,
    },
    newsItemIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "NewsItem" }],
      default: [],
    },
    freshnessAt: {
      type: Date,
      required: true,
      index: true,
    },
    selectionStatus: {
      type: String,
      enum: ["candidate", "ambiguous", "duplicate", "ineligible"],
      default: "candidate",
      index: true,
    },
    deduplicationReason: {
      type: String,
      maxlength: 500,
      default: "",
    },
  },
  { timestamps: true, versionKey: false }
);

storySchema.index({ selectionStatus: 1, freshnessAt: -1 });

module.exports = mongoose.model("Story", storySchema);
