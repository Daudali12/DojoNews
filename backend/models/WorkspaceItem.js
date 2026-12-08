const mongoose = require("mongoose");

const workspaceItemSchema = new mongoose.Schema(
  {
    workspaceId: { type: String, required: true, index: true },
    ownerId: { type: String, required: true, index: true },
    createdBy: { type: String, required: true },
    type: { type: String, enum: ["task"], default: "task", required: true },
    title: { type: String, trim: true, required: true, maxlength: 180 },
    description: { type: String, trim: true, maxlength: 4000, default: "" },
    status: {
      type: String,
      enum: ["open", "in_progress", "done", "cancelled"],
      default: "open",
      required: true,
      index: true,
    },
    tags: [{ type: String, trim: true, lowercase: true, maxlength: 40 }],
    relatedPostIds: [{ type: String, maxlength: 80 }],
    dueAt: { type: Date, default: null },
    sourceWorkflowId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AgentWorkflow",
      default: null,
    },
    sourceActionId: { type: String, maxlength: 80, default: null },
  },
  { timestamps: true, versionKey: false }
);

workspaceItemSchema.index({ workspaceId: 1, updatedAt: -1 });
workspaceItemSchema.index({ ownerId: 1, status: 1, dueAt: 1 });
workspaceItemSchema.index({ title: "text", description: "text", tags: "text" });
workspaceItemSchema.index(
  { sourceWorkflowId: 1, sourceActionId: 1 },
  { unique: true, partialFilterExpression: { sourceActionId: { $type: "string" } } }
);

module.exports = mongoose.model("WorkspaceItem", workspaceItemSchema);
