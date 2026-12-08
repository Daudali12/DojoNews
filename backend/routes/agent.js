const express = require("express");
const rateLimit = require("express-rate-limit");
const mongoose = require("mongoose");
const AgentWorkflow = require("../models/AgentWorkflow");
const Blog = require("../models/Blog");
const Job = require("../models/Job");
const NewsItem = require("../models/NewsItem");
const VectorChunk = require("../models/VectorChunk");
const WorkspaceItem = require("../models/WorkspaceItem");
const { requireAuth, requireCsrf } = require("../auth");
const { normalizeTags } = require("../agent/action-schema");
const { appendWorkflowEvent } = require("../agent/workflow-service");
const { enqueueAgentWorkflowJob } = require("../jobs/queue");

const workflowLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many agent requests. Wait a minute and try again." },
});
const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many newsroom changes. Wait a minute and try again." },
});
const streamLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many workflow streams. Refresh later to resume updates." },
});

function serializedItem(item) {
  return {
    id: String(item._id),
    type: item.type,
    title: item.title,
    description: item.description,
    status: item.status,
    tags: item.tags || [],
    relatedPostIds: item.relatedPostIds || [],
    dueAt: item.dueAt || null,
    sourceWorkflowId: item.sourceWorkflowId ? String(item.sourceWorkflowId) : null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function serializedWorkflow(workflow, { includeEvents = true } = {}) {
  const result = {
    id: String(workflow._id),
    status: workflow.status,
    prompt: workflow.prompt,
    plan: workflow.plan,
    provider: workflow.provider,
    model: workflow.model,
    promptVersion: workflow.promptVersion,
    error: workflow.error,
    lastSequence: workflow.lastSequence,
    createdAt: workflow.createdAt,
    updatedAt: workflow.updatedAt,
    eventsUrl: `/api/agent/workflows/${workflow._id}/events`,
  };
  if (includeEvents) {
    result.events = workflow.events.map((event) => ({
      sequence: event.sequence,
      type: event.type,
      data: event.data,
      createdAt: event.createdAt,
    }));
  }
  return result;
}

function validDueDate(value, { allowNull = true } = {}) {
  if ((value === null || value === undefined || value === "") && allowNull) return null;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  ) return undefined;
  const date = new Date(value);
  if (
    Number.isNaN(date.getTime()) ||
    date <= new Date() ||
    date.getTime() > Date.now() + 365 * 24 * 60 * 60 * 1000
  ) return undefined;
  return date;
}

async function validateRelatedPosts(BlogModel, ownerId, postIds) {
  if (!Array.isArray(postIds) || postIds.length > 10 ||
    postIds.some((id) => typeof id !== "string" || id.length > 80)) {
    return false;
  }
  const uniqueIds = Array.from(new Set(postIds));
  if (!uniqueIds.length) return true;
  const posts = await BlogModel.find({
    _id: { $in: uniqueIds },
    $or: [{ status: "published" }, { authorId: ownerId }],
  }).select("_id");
  return posts.length === uniqueIds.length;
}

function createAgentRouter({
  AgentWorkflowModel = AgentWorkflow,
  WorkspaceItemModel = WorkspaceItem,
  VectorChunkModel = VectorChunk,
  BlogModel = Blog,
  NewsItemModel = NewsItem,
  JobModel = Job,
  logger = console,
} = {}) {
  const router = express.Router();

  router.get("/items", requireAuth, async (req, res) => {
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const query = { ownerId: req.user._id.toString() };
    if (typeof req.query.status === "string" && req.query.status) {
      if (!["open", "in_progress", "done", "cancelled"].includes(req.query.status)) {
        return res.status(400).json({ error: "Choose a supported task status." });
      }
      query.status = req.query.status;
    }
    if (typeof req.query.q === "string" && req.query.q.trim()) {
      const escaped = req.query.q.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { title: { $regex: escaped, $options: "i" } },
        { description: { $regex: escaped, $options: "i" } },
        { tags: { $regex: escaped, $options: "i" } },
      ];
    }
    const items = await WorkspaceItemModel.find(query).sort({ dueAt: 1, updatedAt: -1 }).limit(limit);
    return res.json({ items: items.map(serializedItem) });
  });

  router.post("/items", requireAuth, requireCsrf, writeLimiter, async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({ error: "Provide a newsroom task." });
    }
    const allowed = new Set(["title", "description", "tags", "relatedPostIds", "dueAt"]);
    if (Object.keys(body).some((field) => !allowed.has(field))) {
      return res.status(400).json({ error: "One or more task fields are not supported." });
    }
    if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 180) {
      return res.status(400).json({ error: "Task title must contain 1 to 180 characters." });
    }
    if (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 4000)) {
      return res.status(400).json({ error: "Task description must be 4,000 characters or fewer." });
    }
    let tags;
    try {
      tags = body.tags === undefined ? [] : normalizeTags(body.tags);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    if (!(await validateRelatedPosts(BlogModel, req.user._id.toString(), body.relatedPostIds || []))) {
      return res.status(400).json({ error: "Tasks can link only to published stories or your own posts." });
    }
    const dueAt = validDueDate(body.dueAt);
    if (body.dueAt && !dueAt) {
      return res.status(400).json({ error: "Task due date must be within the next 365 days." });
    }
    const ownerId = req.user._id.toString();
    const item = new WorkspaceItemModel({
      workspaceId: ownerId,
      ownerId,
      createdBy: ownerId,
      type: "task",
      title: body.title.trim(),
      description: (body.description || "").trim(),
      tags,
      relatedPostIds: Array.from(new Set(body.relatedPostIds || [])),
      dueAt,
    });
    await item.save();
    return res.status(201).json(serializedItem(item));
  });

  router.patch("/items/:id", requireAuth, requireCsrf, writeLimiter, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Task ID is invalid." });
    }
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({ error: "Provide task changes." });
    }
    const allowed = new Set(["title", "description", "status", "tags", "relatedPostIds", "dueAt"]);
    if (!Object.keys(body).length || Object.keys(body).some((field) => !allowed.has(field))) {
      return res.status(400).json({ error: "One or more task fields are not supported." });
    }
    const item = await WorkspaceItemModel.findOne({
      _id: req.params.id,
      ownerId: req.user._id.toString(),
    });
    if (!item) return res.status(404).json({ error: "Task not found." });
    if (body.title !== undefined) {
      if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 180) {
        return res.status(400).json({ error: "Task title must contain 1 to 180 characters." });
      }
      item.title = body.title.trim();
    }
    if (body.description !== undefined) {
      if (typeof body.description !== "string" || body.description.length > 4000) {
        return res.status(400).json({ error: "Task description must be 4,000 characters or fewer." });
      }
      item.description = body.description.trim();
    }
    if (body.status !== undefined) {
      if (!["open", "in_progress", "done", "cancelled"].includes(body.status)) {
        return res.status(400).json({ error: "Choose a supported task status." });
      }
      item.status = body.status;
    }
    if (body.tags !== undefined) {
      try {
        item.tags = normalizeTags(body.tags);
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
    }
    if (body.relatedPostIds !== undefined) {
      if (!(await validateRelatedPosts(BlogModel, req.user._id.toString(), body.relatedPostIds))) {
        return res.status(400).json({ error: "Tasks can link only to published stories or your own posts." });
      }
      item.relatedPostIds = Array.from(new Set(body.relatedPostIds));
    }
    if (body.dueAt !== undefined) {
      const dueAt = validDueDate(body.dueAt);
      if (body.dueAt && !dueAt) {
        return res.status(400).json({ error: "Task due date must be within the next 365 days." });
      }
      item.dueAt = dueAt;
    }
    await item.save();
    return res.json(serializedItem(item));
  });

  router.post("/workflows", requireAuth, requireCsrf, workflowLimiter, async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({ error: "Provide an agent request." });
    }
    const allowed = new Set(["prompt", "itemIds"]);
    if (Object.keys(body).some((field) => !allowed.has(field))) {
      return res.status(400).json({ error: "One or more agent request fields are not supported." });
    }
    if (typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.trim().length > 4000) {
      return res.status(400).json({ error: "Agent request must contain 1 to 4,000 characters." });
    }
    const itemIds = body.itemIds === undefined ? [] : body.itemIds;
    if (!Array.isArray(itemIds) || itemIds.length > 20 || itemIds.some((id) => typeof id !== "string" || !mongoose.isValidObjectId(id))) {
      return res.status(400).json({ error: "Select no more than 20 valid task IDs." });
    }
    const ownerId = req.user._id.toString();
    if (itemIds.length) {
      const ownedItems = await WorkspaceItemModel.find({
        _id: { $in: itemIds },
        ownerId,
      }).select("_id");
      if (ownedItems.length !== new Set(itemIds).size) {
        return res.status(404).json({ error: "One or more selected tasks were not found in your workspace." });
      }
    }
    const idempotencyKey = req.get("Idempotency-Key");
    if (idempotencyKey && (idempotencyKey.length > 120 || !/^[a-zA-Z0-9._:-]+$/.test(idempotencyKey))) {
      return res.status(400).json({ error: "Idempotency-Key contains unsupported characters." });
    }
    if (idempotencyKey) {
      const existing = await AgentWorkflowModel.findOne({ ownerId, idempotencyKey });
      if (existing) return res.status(200).json({ workflow: serializedWorkflow(existing) });
    }
    const workflow = new AgentWorkflowModel({
      workspaceId: ownerId,
      ownerId,
      prompt: body.prompt.trim(),
      itemIds: Array.from(new Set(itemIds)),
      idempotencyKey: idempotencyKey || null,
      status: "queued",
    });
    try {
      await workflow.save();
    } catch (error) {
      if (error.code !== 11000 || !idempotencyKey) throw error;
      const existing = await AgentWorkflowModel.findOne({ ownerId, idempotencyKey });
      if (existing) return res.status(200).json({ workflow: serializedWorkflow(existing) });
      throw error;
    }
    await appendWorkflowEvent(workflow, "workflow.queued");
    try {
      await enqueueAgentWorkflowJob({
        JobModel,
        workflowId: workflow._id,
        phase: "plan",
      });
    } catch (error) {
      workflow.status = "failed";
      workflow.error = "The agent job could not be queued.";
      await workflow.save();
      await appendWorkflowEvent(workflow, "workflow.failed", { error: workflow.error });
      logger.error(`Agent workflow ${workflow._id} could not be queued: ${error.message}`);
      return res.status(503).json({ error: workflow.error });
    }
    return res.status(202).json({ workflow: serializedWorkflow(workflow) });
  });

  router.get("/workflows", requireAuth, async (req, res) => {
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const workflows = await AgentWorkflowModel.find({ ownerId: req.user._id.toString() })
      .sort({ createdAt: -1 })
      .limit(limit);
    return res.json({
      workflows: workflows.map((workflow) => serializedWorkflow(workflow, { includeEvents: false })),
    });
  });

  router.get("/workflows/:id", requireAuth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Workflow ID is invalid." });
    }
    const workflow = await AgentWorkflowModel.findOne({
      _id: req.params.id,
      ownerId: req.user._id.toString(),
    });
    if (!workflow) return res.status(404).json({ error: "Workflow not found." });
    return res.json({ workflow: serializedWorkflow(workflow) });
  });

  router.get("/workflows/:id/events", requireAuth, streamLimiter, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Workflow ID is invalid." });
    }
    const ownerId = req.user._id.toString();
    const workflowId = req.params.id;
    const initial = await AgentWorkflowModel.findOne({ _id: workflowId, ownerId });
    if (!initial) return res.status(404).json({ error: "Workflow not found." });
    const afterHeader = Number.parseInt(req.get("Last-Event-ID"), 10);
    const afterQuery = Number.parseInt(req.query.after, 10);
    const requestedSequence = Number.isFinite(afterHeader)
      ? afterHeader
      : Number.isFinite(afterQuery) ? afterQuery : 0;
    let lastSequence = Math.min(Math.max(0, requestedSequence), initial.lastSequence || 0);
    res.status(200);
    res.set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    if (typeof res.flushHeaders === "function") res.flushHeaders();
    let closed = false;
    let polling = false;
    const startedAt = Date.now();
    const poll = async () => {
      if (closed || polling) return;
      polling = true;
      try {
        const workflow = await AgentWorkflowModel.findOne({ _id: workflowId, ownerId });
        if (!workflow) {
          res.write(`event: workflow.event\ndata: ${JSON.stringify({ type: "workflow.failed", data: { error: "Workflow no longer exists." } })}\n\n`);
          res.end();
          closed = true;
          return;
        }
        const firstAvailableSequence = workflow.events[0]?.sequence;
        if (firstAvailableSequence && lastSequence < firstAvailableSequence - 1) {
          const resetSequence = firstAvailableSequence - 1;
          res.write(`id: ${resetSequence}\nevent: workflow.event\ndata: ${JSON.stringify({
            sequence: resetSequence,
            type: "workflow.reset",
            data: {
              status: workflow.status,
              plan: workflow.plan,
              lastSequence: workflow.lastSequence,
            },
            createdAt: workflow.updatedAt,
          })}\n\n`);
          lastSequence = resetSequence;
        }
        for (const event of workflow.events) {
          if (event.sequence <= lastSequence) continue;
          res.write(`id: ${event.sequence}\nevent: workflow.event\ndata: ${JSON.stringify({
            sequence: event.sequence,
            type: event.type,
            data: event.data,
            createdAt: event.createdAt,
          })}\n\n`);
          lastSequence = event.sequence;
        }
        if (["completed", "failed", "cancelled"].includes(workflow.status) && lastSequence >= workflow.lastSequence) {
          res.end();
          closed = true;
        } else if (Date.now() - startedAt > 15 * 60 * 1000) {
          res.end();
          closed = true;
        }
      } catch (error) {
        logger.error(`Agent workflow event stream failed: ${error.message}`);
        if (!res.writableEnded) res.end();
        closed = true;
      } finally {
        polling = false;
      }
    };
    const heartbeat = setInterval(() => {
      if (!closed) res.write(": keepalive\n\n");
    }, 20000);
    const interval = setInterval(poll, 750);
    const cleanup = () => {
      closed = true;
      clearInterval(heartbeat);
      clearInterval(interval);
    };
    res.on("close", cleanup);
    await poll();
  });

  router.post("/workflows/:id/approve", requireAuth, requireCsrf, workflowLimiter, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Workflow ID is invalid." });
    }
    const actionIds = req.body && req.body.actionIds;
    if (!Array.isArray(actionIds) || !actionIds.length || actionIds.length > 8 || actionIds.some((id) => typeof id !== "string")) {
      return res.status(400).json({ error: "Select between 1 and 8 proposed actions." });
    }
    const workflow = await AgentWorkflowModel.findOne({
      _id: req.params.id,
      ownerId: req.user._id.toString(),
    });
    if (!workflow) return res.status(404).json({ error: "Workflow not found." });
    if (workflow.status !== "awaiting_approval") {
      return res.status(409).json({ error: "This workflow is not waiting for approval." });
    }
    const uniqueIds = Array.from(new Set(actionIds));
    const proposedIds = new Set(
      workflow.plan.actions.filter((action) => action.status === "proposed").map((action) => action.id)
    );
    if (uniqueIds.some((id) => !proposedIds.has(id))) {
      return res.status(400).json({ error: "One or more selected actions are no longer available." });
    }
    for (const action of workflow.plan.actions) {
      action.status = uniqueIds.includes(action.id) ? "approved" : "rejected";
    }
    const transition = await AgentWorkflowModel.updateOne(
      { _id: workflow._id, ownerId: req.user._id.toString(), status: "awaiting_approval" },
      { $set: { status: "executing", error: "", plan: workflow.plan } }
    );
    if (!transition.modifiedCount) {
      return res.status(409).json({ error: "This workflow was updated by another request. Refresh and try again." });
    }
    const approvedWorkflow = await AgentWorkflowModel.findOne({
      _id: workflow._id,
      ownerId: req.user._id.toString(),
    });
    await appendWorkflowEvent(approvedWorkflow, "approval.accepted", { actionIds: uniqueIds });
    try {
      await enqueueAgentWorkflowJob({
        JobModel,
        workflowId: approvedWorkflow._id,
        phase: "execute",
        actionIds: uniqueIds,
      });
    } catch (error) {
      approvedWorkflow.status = "failed";
      approvedWorkflow.error = "Approved actions could not be queued.";
      await approvedWorkflow.save();
      await appendWorkflowEvent(approvedWorkflow, "workflow.failed", { error: approvedWorkflow.error });
      logger.error(`Approved agent workflow ${approvedWorkflow._id} could not be queued: ${error.message}`);
      return res.status(503).json({ error: approvedWorkflow.error });
    }
    return res.status(202).json({ workflow: serializedWorkflow(approvedWorkflow) });
  });

  router.post("/workflows/:id/cancel", requireAuth, requireCsrf, writeLimiter, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Workflow ID is invalid." });
    }
    const workflow = await AgentWorkflowModel.findOne({
      _id: req.params.id,
      ownerId: req.user._id.toString(),
    });
    if (!workflow) return res.status(404).json({ error: "Workflow not found." });
    if (!["queued", "planning", "awaiting_approval"].includes(workflow.status)) {
      return res.status(409).json({ error: "Only an unapproved workflow can be cancelled." });
    }
    const transition = await AgentWorkflowModel.updateOne(
      {
        _id: workflow._id,
        ownerId: req.user._id.toString(),
        status: { $in: ["queued", "planning", "awaiting_approval"] },
      },
      { $set: { status: "cancelled" } }
    );
    if (!transition.modifiedCount) {
      return res.status(409).json({ error: "This workflow is already running or finished." });
    }
    const cancelledWorkflow = await AgentWorkflowModel.findOne({
      _id: workflow._id,
      ownerId: req.user._id.toString(),
    });
    await appendWorkflowEvent(cancelledWorkflow, "workflow.cancelled");
    return res.json({ workflow: serializedWorkflow(cancelledWorkflow) });
  });

  return router;
}

module.exports = createAgentRouter;
