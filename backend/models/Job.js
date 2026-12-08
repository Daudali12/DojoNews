const mongoose = require("mongoose");

const jobSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["ingest-source", "generate-post", "agent-workflow"],
      required: true,
      index: true,
    },
    stage: {
      type: String,
      enum: ["queued", "fetch", "normalize", "select", "draft", "validate", "publish", "agent-plan", "agent-execute"],
      default: "queued",
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      maxlength: 300,
    },
    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ["queued", "running", "succeeded", "failed", "quota-blocked", "expired"],
      default: "queued",
      index: true,
    },
    attemptCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalAttemptCount: { type: Number, default: 0, min: 0 },
    manualRetryCount: { type: Number, default: 0, min: 0 },
    maxAttempts: {
      type: Number,
      default: 5,
      min: 1,
      max: 10,
    },
    runAt: {
      type: Date,
      default: Date.now,
      required: true,
      index: true,
    },
    leaseExpiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    lockedBy: {
      type: String,
      maxlength: 120,
      default: "",
    },
    startedAt: {
      type: Date,
      default: null,
    },
    finishedAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      maxlength: 1000,
      default: "",
    },
  },
  { timestamps: true, versionKey: false }
);

jobSchema.index({ status: 1, runAt: 1 });
jobSchema.index({ status: 1, leaseExpiresAt: 1 });

module.exports = mongoose.model("Job", jobSchema);
