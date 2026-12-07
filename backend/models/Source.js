const mongoose = require("mongoose");

const sourceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    type: {
      type: String,
      enum: ["gdelt", "rss"],
      required: true,
    },
    systemKey: {
      type: String,
      trim: true,
      default: "",
    },
    feedUrl: {
      type: String,
      trim: true,
      maxlength: 2048,
      default: "",
    },
    enabled: {
      type: Boolean,
      default: true,
      index: true,
    },
    categories: {
      type: [String],
      enum: ["politics", "ai", "cybersecurity", "markets"],
      default: ["politics", "ai", "cybersecurity", "markets"],
    },
    permittedContentScope: {
      type: String,
      enum: ["headline", "summary", "full-text"],
      default: "summary",
    },
    pollingIntervalMinutes: {
      type: Number,
      min: 60,
      max: 10080,
      default: 1440,
    },
    maxItemsPerPoll: {
      type: Number,
      min: 1,
      max: 250,
      default: 100,
    },
    lastFetchAt: {
      type: Date,
      default: null,
    },
    lastFetchStatus: {
      type: String,
      enum: ["success", "failed", "partial"],
      default: null,
    },
    lastFetchError: {
      type: String,
      maxlength: 500,
      default: "",
    },
    consecutiveFetchFailures: {
      type: Number,
      min: 0,
      default: 0,
    },
  },
  { timestamps: true, versionKey: false }
);

sourceSchema.index(
  { systemKey: 1 },
  { unique: true, partialFilterExpression: { systemKey: { $gt: "" } } }
);

sourceSchema.pre("validate", function validateFeedUrl() {
  if (this.type === "rss" && !this.feedUrl) {
    this.invalidate("feedUrl", "An RSS feed URL is required.");
  }
  if (this.type === "gdelt" && this.feedUrl) {
    this.invalidate("feedUrl", "GDELT uses its fixed discovery endpoint.");
  }
});

module.exports = mongoose.model("Source", sourceSchema);
