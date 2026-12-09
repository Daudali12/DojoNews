const crypto = require("node:crypto");

const MAX_ATTEMPTS = 5;
const DEFAULT_LEASE_MS = 5 * 60 * 1000;

function scheduledAtUtc(now, clockTime) {
  const [hours, minutes] = clockTime.split(":").map(Number);
  return new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      hours,
      minutes
    )
  );
}

function nextScheduledRun(settings, now = new Date()) {
  const runTime = configuredRunTimeUtc(settings);
  const [hours, minutes] = runTime.split(":").map(Number);
  const todayUtc = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      hours,
      minutes
    )
  );
  const nextUtc = now < todayUtc ? todayUtc : new Date(todayUtc.getTime() + 24 * 60 * 60 * 1000);
  // PKT is UTC+5
  const nextPkt = new Date(nextUtc.getTime() + 5 * 60 * 60 * 1000);
  return { nextUtc, nextPkt, runTime };
}

function utcDateKey(date) {
  return date.toISOString().slice(0, 10);
}

function configuredRunTimeUtc(settings) {
  const runTime = settings.dailyRunTimeUtc || process.env.DAILY_RUN_TIME_UTC || "09:00";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(runTime)) {
    throw new Error("DAILY_RUN_TIME_UTC must use 24-hour HH:mm UTC format.");
  }
  return runTime;
}

function defaultRunTimeUtc() {
  return process.env.DAILY_RUN_TIME_UTC || "09:00";
}

async function ensureDefaultGdeltSource(SourceModel) {
  return SourceModel.findOneAndUpdate(
    { systemKey: "gdelt-doc" },
    {
      $setOnInsert: {
        systemKey: "gdelt-doc",
        name: "GDELT DOC API",
        type: "gdelt",
        enabled: true,
        categories: ["politics", "ai", "cybersecurity", "markets"],
        permittedContentScope: "summary",
        pollingIntervalMinutes: 1440,
        maxItemsPerPoll: 100,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

async function enqueueDueSourceJobs({
  SourceModel,
  JobModel,
  SettingsModel,
  now = new Date(),
  forceReschedule = false,
}) {
  const settings = await SettingsModel.findOneAndUpdate(
    { _id: "global" },
    { $setOnInsert: { dailyRunTimeUtc: defaultRunTimeUtc(), enabled: false } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  if (!settings.enabled) {
    return 0;
  }

  const runTime = configuredRunTimeUtc(settings);
  const scheduledAt = scheduledAtUtc(now, runTime);
  const scheduleChanged =
    forceReschedule ||
    (settings.updatedAt &&
      settings.updatedAt.getTime() > now.getTime() - 60 * 60 * 1000);
  const sources = await SourceModel.find({ enabled: true });
  let enqueued = 0;
  for (const source of sources) {
    const pendingJob = await JobModel.exists({
      entityId: source._id,
      type: "ingest-source",
      status: { $in: ["queued", "running"] },
    });
    if (pendingJob) {
      continue;
    }

    const intervalMs = source.pollingIntervalMinutes * 60 * 1000;
    const dailySchedule = source.pollingIntervalMinutes >= 1440;
    if (dailySchedule && now < scheduledAt) {
      continue;
    }
    if (dailySchedule) {
      const alreadyFetchedToday =
        source.lastFetchAt && source.lastFetchAt >= scheduledAt;
      // If the schedule was recently changed, do not skip re-enqueueing even if
      // the source was already fetched at or after the previous scheduled time.
      if (alreadyFetchedToday && !scheduleChanged && !forceReschedule) {
        continue;
      }
      if (
        source.pollingIntervalMinutes > 1440 &&
        source.lastFetchAt &&
        now.getTime() - source.lastFetchAt.getTime() < intervalMs
      ) {
        continue;
      }
    } else {
      if (source.lastFetchAt && now.getTime() - source.lastFetchAt.getTime() < intervalMs) {
        continue;
      }
    }

    // When the schedule changed, clear any terminal jobs for this source today
    // so a fresh job with the new run time can be created.
    if (scheduleChanged && dailySchedule) {
      await JobModel.deleteMany({
        entityId: source._id,
        type: "ingest-source",
        status: { $nin: ["queued", "running"] },
        idempotencyKey: { $regex: `^daily:${source._id}:` },
      });
    }

    const runAt = dailySchedule ? scheduledAt : now;
    const scheduleKey = dailySchedule
      ? utcDateKey(scheduledAt)
      : Math.floor(now.getTime() / intervalMs);
    const idempotencyKey = `${dailySchedule ? "daily" : "interval"}:${source._id}:${scheduleKey}`;
    try {
      const result = await JobModel.updateOne(
        { idempotencyKey },
        {
          $setOnInsert: {
            type: "ingest-source",
            idempotencyKey,
            entityId: source._id,
            status: "queued",
            runAt,
            maxAttempts: MAX_ATTEMPTS,
          },
        },
        { upsert: true }
      );
      if (result.upsertedCount) {
        enqueued += 1;
      }
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }
    }
  }
  return enqueued;
}

async function enqueueManualSourceJob({ JobModel, sourceId, now = new Date() }) {
  const idempotencyKey = `manual:${sourceId}:${crypto.randomUUID()}`;
  const job = new JobModel({
    type: "ingest-source",
    idempotencyKey,
    entityId: sourceId,
    status: "queued",
    runAt: now,
    maxAttempts: MAX_ATTEMPTS,
  });
  await job.save();
  return job;
}

async function enqueueAgentWorkflowJob({
  JobModel,
  workflowId,
  phase,
  actionIds = [],
  now = new Date(),
}) {
  if (!["plan", "execute"].includes(phase)) {
    throw new Error("Agent workflow jobs must use the plan or execute phase.");
  }
  const actionKey = phase === "execute"
    ? crypto.createHash("sha256").update([...actionIds].sort().join(",")).digest("hex").slice(0, 24)
    : "initial";
  const idempotencyKey = `agent:${phase}:${workflowId}:${actionKey}`;
  const job = new JobModel({
    type: "agent-workflow",
    stage: phase === "plan" ? "agent-plan" : "agent-execute",
    idempotencyKey,
    entityId: workflowId,
    payload: { phase, actionIds: [...actionIds] },
    status: "queued",
    runAt: now,
    maxAttempts: MAX_ATTEMPTS,
  });
  try {
    await job.save();
    return job;
  } catch (error) {
    if (error.code !== 11000) throw error;
    if (typeof JobModel.findOne !== "function") return null;
    return JobModel.findOne({ idempotencyKey });
  }
}

async function enqueueCandidateStoryJobs({
  JobModel,
  StoryModel,
  SettingsModel,
  now = new Date(),
  forceRun = false,
}) {
  if (SettingsModel) {
    const settings = await SettingsModel.findOneAndUpdate(
      { _id: "global" },
      { $setOnInsert: { dailyRunTimeUtc: defaultRunTimeUtc(), enabled: false } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    if (!settings.enabled) {
      return 0;
    }
    if (!forceRun && now < scheduledAtUtc(now, configuredRunTimeUtc(settings))) {
      return 0;
    }
  }
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const stories = await StoryModel.find({
    selectionStatus: "candidate",
    freshnessAt: { $gte: cutoff, $lte: now },
  }).sort({ freshnessAt: -1 });
  let enqueued = 0;
  for (const story of stories) {
    const idempotencyKey = `generate:${story._id}`;
    try {
      const result = await JobModel.updateOne(
        { idempotencyKey },
        {
          $setOnInsert: {
            type: "generate-post",
            idempotencyKey,
            entityId: story._id,
            status: "queued",
            runAt: now,
            maxAttempts: MAX_ATTEMPTS,
          },
        },
        { upsert: true }
      );
      if (result.upsertedCount) {
        enqueued += 1;
      }
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }
    }
  }
  return enqueued;
}

async function claimNextJob({
  JobModel,
  workerId,
  now = new Date(),
  leaseMs = DEFAULT_LEASE_MS,
  allowedTypes,
}) {
  await JobModel.updateMany(
    {
      status: "running",
      leaseExpiresAt: { $lte: now },
      $expr: { $gte: ["$attemptCount", "$maxAttempts"] },
    },
    {
      $set: {
        status: "failed",
        finishedAt: now,
        lockedBy: "",
        leaseExpiresAt: null,
        lastError: "Worker lease expired after the final attempt.",
      },
    }
  );

  const typeFilter = Array.isArray(allowedTypes) && allowedTypes.length
    ? { type: { $in: allowedTypes } }
    : {};

  return JobModel.findOneAndUpdate(
    {
      ...typeFilter,
      $or: [
        { status: "queued", runAt: { $lte: now } },
        {
          status: "running",
          leaseExpiresAt: { $lte: now },
          $expr: { $lt: ["$attemptCount", "$maxAttempts"] },
        },
      ],
    },
    {
      $set: {
        status: "running",
        lockedBy: workerId,
        leaseExpiresAt: new Date(now.getTime() + leaseMs),
        startedAt: now,
        lastError: "",
      },
      $inc: { attemptCount: 1, totalAttemptCount: 1 },
    },
    {
      new: true,
      sort: { runAt: 1, createdAt: 1 },
    }
  );
}

async function renewJobLease({
  JobModel,
  jobId,
  workerId,
  now = new Date(),
  leaseMs = DEFAULT_LEASE_MS,
}) {
  const result = await JobModel.updateOne(
    { _id: jobId, status: "running", lockedBy: workerId },
    { $set: { leaseExpiresAt: new Date(now.getTime() + leaseMs) } }
  );
  if (!result.modifiedCount) {
    throw new Error("Worker no longer owns the job lease.");
  }
}

async function completeJob({ JobModel, jobId, workerId, stage, now = new Date() }) {
  const result = await JobModel.updateOne(
    { _id: jobId, status: "running", lockedBy: workerId },
    {
      $set: {
        status: "succeeded",
        ...(stage ? { stage } : {}),
        finishedAt: now,
        lockedBy: "",
        leaseExpiresAt: null,
      },
    }
  );
  if (!result.modifiedCount) {
    throw new Error("Worker no longer owns the job lease.");
  }
}

async function failJob({ JobModel, job, workerId, error, now = new Date() }) {
  const terminal = job.attemptCount >= job.maxAttempts || error.permanent === true || error.retryable === false;
  const backoffMs = Math.min(60 * 60 * 1000, 60 * 1000 * 2 ** (job.attemptCount - 1));
  const result = await JobModel.updateOne(
    { _id: job._id, status: "running", lockedBy: workerId },
    {
      $set: {
        status: terminal ? (error.status === 429 ? "quota-blocked" : "failed") : "queued",
        ...(error.stage ? { stage: error.stage } : {}),
        runAt: terminal ? job.runAt : new Date(now.getTime() + backoffMs),
        finishedAt: terminal ? now : null,
        lockedBy: "",
        leaseExpiresAt: null,
        lastError: String(error.message || error).slice(0, 1000),
      },
    }
  );
  if (!result.modifiedCount) {
    throw new Error("Worker no longer owns the job lease.");
  }
  return terminal ? (error.status === 429 ? "quota-blocked" : "failed") : "queued";
}

async function expireJob({ JobModel, jobId, workerId, error, now = new Date() }) {
  const result = await JobModel.updateOne(
    { _id: jobId, status: "running", lockedBy: workerId },
    {
      $set: {
        status: "expired",
        ...(error.stage ? { stage: error.stage } : {}),
        finishedAt: now,
        lockedBy: "",
        leaseExpiresAt: null,
        lastError: String(error.message || error).slice(0, 1000),
      },
    }
  );
  if (!result.modifiedCount) {
    throw new Error("Worker no longer owns the job lease.");
  }
  return "expired";
}

module.exports = {
  DEFAULT_LEASE_MS,
  MAX_ATTEMPTS,
  claimNextJob,
  completeJob,
  configuredRunTimeUtc,
  enqueueDueSourceJobs,
  enqueueAgentWorkflowJob,
  enqueueCandidateStoryJobs,
  enqueueManualSourceJob,
  expireJob,
  ensureDefaultGdeltSource,
  failJob,
  nextScheduledRun,
  renewJobLease,
  scheduledAtUtc,
};
