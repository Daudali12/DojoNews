const mongoose = require("mongoose");

const automationSettingsSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      default: "global",
    },
    dailyRunTimeUtc: {
      type: String,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
      default: "09:00",
      required: true,
    },
    enabled: {
      type: Boolean,
      default: false,
      required: true,
    },
    updatedBy: {
      type: String,
      default: "",
    },
    workerHeartbeatAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true, versionKey: false }
);

module.exports = mongoose.model("AutomationSettings", automationSettingsSchema);
