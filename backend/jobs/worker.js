const crypto = require("node:crypto");
const Job = require("../models/Job");
const NewsItem = require("../models/NewsItem");
const Source = require("../models/Source");
const Story = require("../models/Story");
const AutomationSettings = require("../models/AutomationSettings");
const Blog = require("../models/Blog");
const PostRevision = require("../models/PostRevision");
const AuditEvent = require("../models/AuditEvent");
const AgentWorkflow = require("../models/AgentWorkflow");
const WorkspaceItem = require("../models/WorkspaceItem");
const VectorChunk = require("../models/VectorChunk");
const { publishAutomatedStory } = require("../automation/publishing");
const { ingestSource } = require("../ingestion/pipeline");
const { appendWorkflowEvent, processAgentWorkflowJob } = require("../agent/workflow-service");
const {
  DEFAULT_LEASE_MS,
  claimNextJob,
  completeJob,
  enqueueAgentWorkflowJob,
  enqueueDueSourceJobs,
  ensureDefaultGdeltSource,
  enqueueCandidateStoryJobs,
  expireJob,
  failJob,
  renewJobLease,
} = require("./queue");

function createWorker({
  JobModel = Job,
  NewsItemModel = NewsItem,
  SourceModel = Source,
  StoryModel = Story,
  SettingsModel = AutomationSettings,
  BlogModel = Blog,
  RevisionModel = PostRevision,
  AuditEventModel = AuditEvent,
  AgentWorkflowModel = AgentWorkflow,
  WorkspaceItemModel = WorkspaceItem,
  VectorChunkModel = VectorChunk,
  workerId = `worker-${crypto.randomUUID()}`,
  safeFetch,
  logger = console,
  pollIntervalMs = 15000,
  leaseMs = DEFAULT_LEASE_MS,
  maxJobsPerTick = Math.min(8, Math.max(1, Number.parseInt(process.env.WORKER_CONCURRENCY, 10) || 1)),
} = {}) {
  let timer;
  let heartbeatTimer;
  let active = false;
  let stopped = false;
  const concurrency = Math.min(8, Math.max(1, Number.parseInt(maxJobsPerTick, 10) || 1));

  async function processOneJob(now = new Date(), allowedTypes) {
    const job = await claimNextJob({ JobModel, workerId, now, leaseMs, allowedTypes });
    if (!job) {
      return false;
    }

    let leaseTimer;
    try {
      leaseTimer = setInterval(() => {
        renewJobLease({ JobModel, jobId: job._id, workerId, leaseMs }).catch((error) => {
          logger.error(`Job ${job._id} lease renewal failed: ${error.message}`);
        });
      }, Math.max(1000, Math.floor(leaseMs / 3)));

      if (job.type === "ingest-source") {
        await JobModel.updateOne({ _id: job._id, lockedBy: workerId }, { $set: { stage: "fetch" } }).catch(() => {});
        const source = await SourceModel.findById(job.entityId);
        if (!source || !source.enabled) {
          await completeJob({ JobModel, jobId: job._id, workerId, stage: "fetch" });
          return true;
        }
        const ingestionOptions = { NewsItemModel, StoryModel, AuditEventModel };
        if (safeFetch) {
          ingestionOptions.safeFetch = safeFetch;
        }
        const result = await ingestSource(source, ingestionOptions);
        source.lastFetchAt = new Date();
        source.lastFetchStatus = result.warnings.length ? "partial" : "success";
        source.lastFetchError = result.warnings.join(" | ").slice(0, 500);
        source.consecutiveFetchFailures = result.warnings.length
          ? (source.consecutiveFetchFailures || 0) + 1
          : 0;
        await source.save();
        logger.info(
          `Ingested source ${source.name}: ${result.newItems} new, ${result.duplicates} duplicate, ${result.ambiguous} ambiguous, ${result.warnings.length} warning(s).`
        );
        await completeJob({ JobModel, jobId: job._id, workerId, stage: "normalize" });
        return true;
      } else if (job.type === "generate-post") {
        await JobModel.updateOne({ _id: job._id, lockedBy: workerId }, { $set: { stage: "select" } }).catch(() => {});
        const story = await StoryModel.findById(job.entityId);
        if (!story || story.selectionStatus === "ambiguous") {
          await completeJob({ JobModel, jobId: job._id, workerId, stage: "select" });
          return true;
        }
        const result = await publishAutomatedStory({
          story,
          NewsItemModel,
          StoryModel,
          BlogModel,
          RevisionModel,
          AuditEventModel,
          SettingsModel,
          now,
        });
        logger.info(`Automated post ${result.status}: ${result.postId}.`);
        await completeJob({ JobModel, jobId: job._id, workerId, stage: "publish" });
        return true;
      } else if (job.type === "agent-workflow") {
        await JobModel.updateOne(
          { _id: job._id, lockedBy: workerId },
          { $set: { stage: job.payload?.phase === "execute" ? "agent-execute" : "agent-plan" } }
        );
        await processAgentWorkflowJob({
          workflowId: job.entityId,
          phase: job.payload?.phase,
          actionIds: job.payload?.actionIds || [],
          models: {
            AgentWorkflowModel,
            WorkspaceItemModel,
            VectorChunkModel,
            BlogModel,
            NewsItemModel,
          },
          logger,
        });
        await completeJob({
          JobModel,
          jobId: job._id,
          workerId,
          stage: job.payload?.phase === "execute" ? "agent-execute" : "agent-plan",
        });
        return true;
      } else {
        throw new Error(`Unsupported job type: ${job.type}`);
      }
    } catch (error) {
      const errorMessage = String(error.message || error);
      const errorStatus = error.status || null;
      const isQuota = errorStatus === 429;
      logger.error(
        `Job ${job._id} failed: ${errorMessage}${isQuota ? " [QUOTA/429]" : ""}${
          errorStatus ? ` (HTTP ${errorStatus})` : ""
        }`
      );
      if (job.type === "ingest-source") {
        error.stage = error.stage || "fetch";
        await SourceModel.updateOne(
          { _id: job.entityId },
          {
            $set: {
              lastFetchAt: new Date(),
              lastFetchStatus: "failed",
              lastFetchError: errorMessage.slice(0, 500),
            },
            $inc: { consecutiveFetchFailures: 1 },
          }
        );
      }
      const status = error.expired
        ? await expireJob({ JobModel, jobId: job._id, workerId, error })
        : await failJob({ JobModel, job, workerId, error });
      if (job.type === "agent-workflow") {
        const workflow = await AgentWorkflowModel.findById(job.entityId);
        if (workflow && !["completed", "cancelled"].includes(workflow.status)) {
          if (status === "queued") {
            workflow.status = job.payload?.phase === "execute" ? "executing" : "queued";
            workflow.error = errorMessage.slice(0, 1000);
            await workflow.save();
            await appendWorkflowEvent(workflow, "workflow.retrying", {
              attempt: job.attemptCount,
              error: errorMessage,
              retryable: error.retryable === true,
              quota: isQuota,
            });
          } else {
            workflow.status = "failed";
            workflow.error = errorMessage.slice(0, 1000);
            await workflow.save();
            await appendWorkflowEvent(workflow, "workflow.failed", {
              error: workflow.error,
              quota: isQuota,
              httpStatus: errorStatus,
            });
          }
        }
      }
      logger.info(
        `Job ${job._id} is ${status}.${isQuota ? " Provider quota may be exhausted." : ""}`
      );
      return true;
    } finally {
      if (leaseTimer) {
        clearInterval(leaseTimer);
      }
    }
  }

  async function tick(now = new Date()) {
    if (active || stopped) {
      return;
    }
    active = true;
    try {
      await ensureDefaultGdeltSource(SourceModel);
      await enqueueDueSourceJobs({ SourceModel, JobModel, SettingsModel, now });
      await enqueueCandidateStoryJobs({ JobModel, StoryModel, SettingsModel, now });
      if (AgentWorkflowModel.db?.readyState === 1) {
        const recoverable = await AgentWorkflowModel.find({
          status: { $in: ["queued", "executing"] },
        }).sort({ createdAt: 1 }).limit(50);
        let recovered = 0;
        for (const workflow of recoverable) {
          const phase = workflow.status === "queued" ? "plan" : "execute";
          const actionIds = phase === "execute"
            ? workflow.plan.actions
              .filter((action) => action.status === "approved")
              .map((action) => action.id)
            : [];
          const job = await enqueueAgentWorkflowJob({
            JobModel,
            workflowId: workflow._id,
            phase,
            actionIds,
            now,
          });
          if (job) recovered += 1;
        }
        if (recovered) {
          logger.info(
            `Recovered ${recovered} agent-workflow job(s) for pending workflows.`
          );
        }
      }
      const settings = await SettingsModel.findOneAndUpdate(
        { _id: "global" },
        { $setOnInsert: { dailyRunTimeUtc: "09:00", enabled: false } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      const allowedTypes = settings?.enabled ? undefined : ["ingest-source", "agent-workflow"];
      let processed = 0;
      while (processed < concurrency) {
        const batchSize = concurrency - processed;
        const outcomes = await Promise.all(
          Array.from({ length: batchSize }, () => processOneJob(now, allowedTypes))
        );
        const claimed = outcomes.filter(Boolean).length;
        processed += claimed;
        if (claimed === 0) break;
      }
    } finally {
      active = false;
    }
  }

  function start() {
    if (timer) {
      return;
    }
    stopped = false;
    const writeHeartbeat = () => {
      SettingsModel.updateOne(
        { _id: "global" },
        { $set: { workerHeartbeatAt: new Date() } },
        { upsert: true }
      ).catch((error) => logger.error(`Worker heartbeat update failed: ${error.message}`));
    };
    writeHeartbeat();
    heartbeatTimer = setInterval(writeHeartbeat, Math.max(5000, pollIntervalMs));
    timer = setInterval(() => {
      tick().catch((error) => logger.error(`Worker cycle failed: ${error.message}`));
    }, pollIntervalMs);
    tick().catch((error) => logger.error(`Initial worker cycle failed: ${error.message}`));
  }

  function stop() {
    stopped = true;
    if (timer) {
      clearInterval(timer);
      timer = undefined;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
    }
  }

  return { processOneJob, start, stop, tick, workerId };
}

module.exports = { createWorker };
