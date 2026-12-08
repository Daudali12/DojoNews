const mongoose = require("mongoose");

const workflowActionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, maxlength: 80 },
    type: {
      type: String,
      enum: ["tag_workspace_item", "link_workspace_item_to_post", "schedule_task"],
      required: true,
    },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    input: { type: mongoose.Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ["proposed", "approved", "succeeded", "rejected", "failed"],
      default: "proposed",
      required: true,
    },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false }
);

const workflowEventSchema = new mongoose.Schema(
  {
    sequence: { type: Number, required: true },
    type: { type: String, required: true, maxlength: 80 },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now, required: true },
  },
  { _id: false }
);

const agentWorkflowSchema = new mongoose.Schema(
  {
    workspaceId: { type: String, required: true, index: true },
    ownerId: { type: String, required: true, index: true },
    prompt: { type: String, required: true, maxlength: 4000 },
    itemIds: [{ type: String, maxlength: 80 }],
    idempotencyKey: { type: String, default: null, maxlength: 120 },
    status: {
      type: String,
      enum: [
        "queued",
        "planning",
        "awaiting_approval",
        "executing",
        "completed",
        "failed",
        "cancelled",
      ],
      default: "queued",
      required: true,
      index: true,
    },
    provider: { type: String, trim: true, maxlength: 40, default: "" },
    model: { type: String, trim: true, maxlength: 120, default: "" },
    promptVersion: { type: String, trim: true, maxlength: 80, default: "" },
    plan: {
      summary: { type: String, trim: true, maxlength: 1000, default: "" },
      actions: { type: [workflowActionSchema], default: [] },
    },
    events: { type: [workflowEventSchema], default: [] },
    lastSequence: { type: Number, default: 0 },
    error: { type: String, trim: true, maxlength: 1000, default: "" },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true, versionKey: false }
);

agentWorkflowSchema.index({ workspaceId: 1, createdAt: -1 });
agentWorkflowSchema.index({ ownerId: 1, status: 1 });
agentWorkflowSchema.index(
  { ownerId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
);
agentWorkflowSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("AgentWorkflow", agentWorkflowSchema);
