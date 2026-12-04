const mongoose = require("mongoose");

const auditEventSchema = new mongoose.Schema(
  {
    actor: { type: String, required: true, maxlength: 200 },
    action: { type: String, required: true, maxlength: 120, index: true },
    targetType: { type: String, maxlength: 80, default: "" },
    targetId: { type: String, maxlength: 200, default: "" },
    state: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, versionKey: false }
);

auditEventSchema.index({ createdAt: -1 });
module.exports = mongoose.model("AuditEvent", auditEventSchema);
