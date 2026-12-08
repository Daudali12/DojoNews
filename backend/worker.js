require("dotenv").config();

const mongoose = require("mongoose");
const AutomationSettings = require("./models/AutomationSettings");
const Blog = require("./models/Blog");
const PostRevision = require("./models/PostRevision");
const AuditEvent = require("./models/AuditEvent");
const Job = require("./models/Job");
const AgentWorkflow = require("./models/AgentWorkflow");
const NewsItem = require("./models/NewsItem");
const Source = require("./models/Source");
const Story = require("./models/Story");
const VectorChunk = require("./models/VectorChunk");
const WorkspaceItem = require("./models/WorkspaceItem");
const { createWorker } = require("./jobs/worker");

async function startWorker() {
  const mongoUri = process.env.MONGODB_URI && process.env.MONGODB_URI.trim();
  if (!mongoUri) {
    throw new Error("Set MONGODB_URI before starting the background worker.");
  }

  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
  });
  await Promise.all(
    [
      AutomationSettings,
      AuditEvent,
      AgentWorkflow,
      Blog,
      PostRevision,
      Job,
      NewsItem,
      Source,
      Story,
      VectorChunk,
      WorkspaceItem,
    ].map((model) => model.init())
  );

  const worker = createWorker();
  worker.start();
  console.log("DojoNews ingestion worker started.");

  const shutdown = async () => {
    worker.stop();
    try {
      await mongoose.disconnect();
      process.exit(0);
    } catch (error) {
      console.error(`Worker shutdown failed: ${error.message}`);
      process.exitCode = 1;
    }
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

if (require.main === module) {
  startWorker().catch((error) => {
    console.error(`Worker startup failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = startWorker;
