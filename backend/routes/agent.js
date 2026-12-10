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

const {
  createWorkflow,
  listWorkflows,
  streamEvents,
  getWorkflow,
  approveWorkflow,
  cancelWorkflow,
} = require("../controllers/agentController");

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
  )
    return undefined;
  const date = new Date(value);
  if (
    Number.isNaN(date.getTime()) ||
    date <= new Date() ||
    date.getTime() > Date.now() + 365 * 24 * 60 * 60 * 1000
  )
    return undefined;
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

  // Agent workflow routes - using controllers with model passing
  router.post(
    "/workflows",
    requireAuth,
    requireCsrf,
    workflowLimiter,
    async (req, res) => {
      await createWorkflow(req, res, {
        AgentWorkflowModel,
        WorkspaceItemModel,
        BlogModel,
        NewsItemModel,
        JobModel,
      });
    }
  );
  router.get("/workflows", requireAuth, async (req, res) => {
    await listWorkflows(req, res, {
      AgentWorkflowModel,
      WorkspaceItemModel: WorkspaceItemModel,
      BlogModel,
      NewsItemModel,
      JobModel,
    });
  });
  router.get(
    "/workflows/:id/events",
    requireAuth,
    streamLimiter,
    async (req, res) => {
      await streamEvents(req, res, {
        AgentWorkflowModel,
      });
    }
  );
  router.get("/workflows/:id", requireAuth, async (req, res) => {
    await getWorkflow(req, res, {
      AgentWorkflowModel,
    });
  });
  router.post(
    "/workflows/:id/approve",
    requireAuth,
    requireCsrf,
    workflowLimiter,
    async (req, res) => {
      await approveWorkflow(req, res, {
        AgentWorkflowModel,
        JobModel,
      });
    }
  );
  router.post(
    "/workflows/:id/cancel",
    requireAuth,
    requireCsrf,
    writeLimiter,
    async (req, res) => {
      await cancelWorkflow(req, res, {
        AgentWorkflowModel,
      });
    }
  );

  return router;
}

module.exports = createAgentRouter;