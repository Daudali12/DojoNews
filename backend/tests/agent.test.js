const assert = require("node:assert/strict");
const express = require("express");
const session = require("express-session");
const mongoose = require("mongoose");
const { after, before, test } = require("node:test");
const { normalizePlan } = require("../agent/action-schema");
const { retrieveAgentContext } = require("../agent/retrieval");
const {
  appendWorkflowEvent,
  executeAction,
  processAgentWorkflowJob,
} = require("../agent/workflow-service");
const createAgentRouter = require("../routes/agent");
const { createWorker } = require("../jobs/worker");

const users = new Map([
  ["writer-one", { _id: "writer-one", active: true, role: "writer" }],
  ["writer-two", { _id: "writer-two", active: true, role: "writer" }],
]);
const items = new Map();
const workflows = new Map();
const jobs = [];

class FakeUser {
  static async findById(id) {
    return users.get(String(id)) || null;
  }
}

class FakeQuery {
  constructor(values) {
    this.values = values;
  }

  sort() {
    return this;
  }

  limit(count) {
    this.values = this.values.slice(0, count);
    return this;
  }

  select() {
    return this;
  }

  then(resolve, reject) {
    return Promise.resolve(this.values).then(resolve, reject);
  }
}

function matches(record, query) {
  if (query.$or && !query.$or.some((condition) => matches(record, condition))) {
    return false;
  }
  return Object.entries(query).every(([key, value]) => {
    if (key === "$or") return true;
    if (key === "_id" && value && value.$in) {
      return value.$in.map(String).includes(String(record._id));
    }
    if (key === "status" && value && value.$in) {
      return value.$in.includes(record.status);
    }
    return String(record[key]) === String(value);
  });
}

class FakeWorkspaceItem {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = new mongoose.Types.ObjectId().toString();
    this.createdAt = new Date();
    this.updatedAt = this.createdAt;
  }

  async save() {
    this.updatedAt = new Date();
    items.set(this._id, this);
    return this;
  }

  static find(query) {
    return new FakeQuery(Array.from(items.values()).filter((item) => matches(item, query)));
  }

  static async findOne(query) {
    return Array.from(items.values()).find((item) => matches(item, query)) || null;
  }
}

class FakeWorkflow {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = new mongoose.Types.ObjectId().toString();
    this.plan = { summary: "", actions: [] };
    this.events = [];
    this.lastSequence = 0;
    this.createdAt = new Date();
    this.updatedAt = this.createdAt;
  }

  async save() {
    this.updatedAt = new Date();
    workflows.set(this._id, this);
    return this;
  }

  static find(query) {
    return new FakeQuery(Array.from(workflows.values()).filter((workflow) => matches(workflow, query)));
  }

  static async findOne(query) {
    return Array.from(workflows.values()).find((workflow) => matches(workflow, query)) || null;
  }

  static async updateOne(query, update) {
    const workflow = Array.from(workflows.values()).find((candidate) => matches(candidate, query));
    if (!workflow) return { modifiedCount: 0 };
    Object.assign(workflow, update.$set || {});
    await workflow.save();
    return { modifiedCount: 1 };
  }

  static async findById(id) {
    return workflows.get(String(id)) || null;
  }
}

class FakeJob {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = new mongoose.Types.ObjectId().toString();
  }

  async save() {
    jobs.push(this);
    return this;
  }
}

class FakeWorkerJobModel {
  static job;

  static async updateMany() {
    return { modifiedCount: 0 };
  }

  static async findOneAndUpdate(filter, update) {
    const allowedTypes = filter.type?.$in;
    if (
      !this.job ||
      this.job.status !== "queued" ||
      (allowedTypes && !allowedTypes.includes(this.job.type))
    ) return null;
    Object.assign(this.job, update.$set);
    this.job.attemptCount += update.$inc.attemptCount;
    return this.job;
  }

  static async updateOne(query, update) {
    if (
      !this.job ||
      String(query._id) !== String(this.job._id) ||
      this.job.status !== query.status ||
      this.job.lockedBy !== query.lockedBy
    ) return { modifiedCount: 0 };
    Object.assign(this.job, update.$set || {});
    return { modifiedCount: 1 };
  }
}

const app = express();
app.use(express.json());
app.use(session({
  name: "agent-test.sid",
  secret: "agent-test-session-secret",
  resave: false,
  saveUninitialized: false,
}));
app.locals.UserModel = FakeUser;
app.get("/test-session/:userId", (req, res) => {
  req.session.userId = req.params.userId;
  req.session.csrfToken = "agent-test-csrf";
  res.json({ ok: true });
});
app.use("/api/agent", createAgentRouter({
  AgentWorkflowModel: FakeWorkflow,
  WorkspaceItemModel: FakeWorkspaceItem,
  BlogModel: { find: () => new FakeQuery([]) },
  JobModel: FakeJob,
  logger: { error() {}, warn() {}, info() {} },
}));
const server = app.listen(0);
let baseUrl;

before(async () => {
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  items.clear();
  workflows.clear();
  jobs.length = 0;
});

async function sessionFor(userId) {
  const response = await fetch(`${baseUrl}/test-session/${userId}`);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  return { cookie, csrfToken: "agent-test-csrf" };
}

function authenticatedHeaders(auth, csrf = false) {
  return {
    Cookie: auth.cookie,
    ...(csrf ? { "X-CSRF-Token": auth.csrfToken } : {}),
  };
}

test("newsroom tasks and workflow plans are scoped to the signed-in writer", async () => {
  items.clear();
  workflows.clear();
  jobs.length = 0;
  const firstWriter = await sessionFor("writer-one");
  const secondWriter = await sessionFor("writer-two");

  const createdResponse = await fetch(`${baseUrl}/api/agent/items`, {
    method: "POST",
    headers: {
      ...authenticatedHeaders(firstWriter, true),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title: "Review policy coverage", tags: ["AI", "policy"] }),
  });
  assert.equal(createdResponse.status, 201);
  const createdItem = await createdResponse.json();
  assert.equal(createdItem.title, "Review policy coverage");
  assert.deepEqual(createdItem.tags, ["ai", "policy"]);

  const secondWriterItems = await fetch(`${baseUrl}/api/agent/items`, {
    headers: authenticatedHeaders(secondWriter),
  });
  assert.deepEqual((await secondWriterItems.json()).items, []);

  const workflowResponse = await fetch(`${baseUrl}/api/agent/workflows`, {
    method: "POST",
    headers: {
      ...authenticatedHeaders(firstWriter, true),
      "Content-Type": "application/json",
      "Idempotency-Key": "request-001",
    },
    body: JSON.stringify({
      prompt: "tag | item=Review policy | tags=ai,review",
      itemIds: [createdItem.id],
    }),
  });
  assert.equal(workflowResponse.status, 202);
  const { workflow } = await workflowResponse.json();
  assert.equal(workflows.get(workflow.id).itemIds[0], createdItem.id);
  assert.equal(jobs.length, 1);
  const eventResponse = await fetch(`${baseUrl}${workflow.eventsUrl}?after=0`, {
    headers: authenticatedHeaders(firstWriter),
  });
  assert.equal(eventResponse.status, 200);
  const eventReader = eventResponse.body.getReader();
  const firstEvent = await eventReader.read();
  assert.match(new TextDecoder().decode(firstEvent.value), /workflow\.queued/);
  await eventReader.cancel();

  const replayResponse = await fetch(`${baseUrl}/api/agent/workflows`, {
    method: "POST",
    headers: {
      ...authenticatedHeaders(firstWriter, true),
      "Content-Type": "application/json",
      "Idempotency-Key": "request-001",
    },
    body: JSON.stringify({
      prompt: "different retry body",
      itemIds: [createdItem.id],
    }),
  });
  assert.equal(replayResponse.status, 200);
  assert.equal((await replayResponse.json()).workflow.id, workflow.id);
  assert.equal(jobs.length, 1);

  const inaccessible = await fetch(`${baseUrl}/api/agent/workflows/${workflow.id}`, {
    headers: authenticatedHeaders(secondWriter),
  });
  assert.equal(inaccessible.status, 404);
});

test("agent API rejects malformed and cross-tenant task selections", async () => {
  const firstWriter = await sessionFor("writer-one");
  const secondWriter = await sessionFor("writer-two");
  const invalidIdResponse = await fetch(`${baseUrl}/api/agent/workflows`, {
    method: "POST",
    headers: {
      ...authenticatedHeaders(firstWriter, true),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ prompt: "do something", itemIds: ["not-an-object-id"] }),
  });
  assert.equal(invalidIdResponse.status, 400);

  const otherWriterItem = new FakeWorkspaceItem({
    ownerId: "writer-two",
    workspaceId: "writer-two",
    createdBy: "writer-two",
    type: "task",
    title: "Private task",
    description: "",
    status: "open",
    tags: [],
    relatedPostIds: [],
  });
  await otherWriterItem.save();
  const crossTenantResponse = await fetch(`${baseUrl}/api/agent/workflows`, {
    method: "POST",
    headers: {
      ...authenticatedHeaders(firstWriter, true),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ prompt: "tag my task", itemIds: [otherWriterItem._id] }),
  });
  assert.equal(crossTenantResponse.status, 404);
});

test("offline planner proposes context-backed actions that execute only after writer approval", async () => {
  items.clear();
  workflows.clear();
  const task = new FakeWorkspaceItem({
    ownerId: "writer-one",
    workspaceId: "writer-one",
    createdBy: "writer-one",
    type: "task",
    title: "Review AI policy",
    description: "",
    status: "open",
    tags: [],
    relatedPostIds: [],
  });
  await task.save();
  const workflow = new FakeWorkflow({
    ownerId: "writer-one",
    workspaceId: "writer-one",
    prompt: "tag | item=Review AI policy | tags=ai,review",
    itemIds: [task._id],
    status: "queued",
  });
  await workflow.save();

  await processAgentWorkflowJob({
    workflowId: workflow._id,
    phase: "plan",
    models: {
      AgentWorkflowModel: FakeWorkflow,
      WorkspaceItemModel: FakeWorkspaceItem,
      BlogModel: { find: () => new FakeQuery([]) },
      NewsItemModel: { find: () => new FakeQuery([]) },
      providerConfig: { mode: "stub" },
    },
    logger: { warn() {}, error() {} },
  });

  assert.equal(workflow.status, "awaiting_approval");
  assert.equal(workflow.plan.actions[0].type, "tag_workspace_item");
  assert.equal(workflow.plan.actions[0].input.itemId, task._id);
  assert.deepEqual(workflow.plan.actions[0].input.tags, ["ai", "review"]);
  assert.deepEqual(workflow.events.map((event) => event.type), [
    "workflow.started",
    "retrieval.completed",
    "plan.ready",
  ]);
  const writer = await sessionFor("writer-one");
  const jobsBeforeApproval = jobs.length;
  const approvalResponse = await fetch(`${baseUrl}/api/agent/workflows/${workflow._id}/approve`, {
    method: "POST",
    headers: {
      ...authenticatedHeaders(writer, true),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ actionIds: [workflow.plan.actions[0].id] }),
  });
  assert.equal(approvalResponse.status, 202);
  assert.equal(workflow.status, "executing");
  assert.equal(workflow.plan.actions[0].status, "approved");
  assert.equal(jobs.length, jobsBeforeApproval + 1);
  await processAgentWorkflowJob({
    workflowId: workflow._id,
    phase: "execute",
    actionIds: [workflow.plan.actions[0].id],
    models: {
      AgentWorkflowModel: FakeWorkflow,
      WorkspaceItemModel: FakeWorkspaceItem,
      BlogModel: { findOne: async () => null },
    },
    logger: { error() {} },
  });
  assert.equal(workflow.status, "completed");
  assert.deepEqual(task.tags, ["ai", "review"]);
  assert.throws(() => normalizePlan({
    summary: "Perform an unsupported operation.",
    actions: [{
      type: "publish_post",
      reason: "This operation is not allowed.",
      input: {},
    }],
  }, { items: [], posts: [] }), /unsupported action/);
});

test("approved newsroom actions update owned tasks and scheduled actions are idempotent", async () => {
  items.clear();
  const workflowId = new mongoose.Types.ObjectId().toString();
  const workflow = { _id: workflowId, ownerId: "writer-one" };
  const task = new FakeWorkspaceItem({
    ownerId: "writer-one",
    workspaceId: "writer-one",
    createdBy: "writer-one",
    type: "task",
    title: "Tag this story",
    description: "",
    status: "open",
    tags: [],
    relatedPostIds: [],
  });
  await task.save();
  const tagAction = {
    id: "action-1",
    type: "tag_workspace_item",
    input: { itemId: task._id, tags: ["ai"] },
  };
  const models = {
    WorkspaceItemModel: FakeWorkspaceItem,
    BlogModel: { findOne: async () => null },
  };
  await executeAction({ workflow, action: tagAction, models });
  assert.deepEqual(task.tags, ["ai"]);

  const scheduleAction = {
    id: "action-2",
    type: "schedule_task",
    input: {
      title: "Review the source",
      description: "",
      dueAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      tags: ["review"],
      relatedPostIds: [],
    },
  };
  const firstResult = await executeAction({ workflow, action: scheduleAction, models });
  const secondResult = await executeAction({ workflow, action: scheduleAction, models });
  assert.equal(firstResult.itemId, secondResult.itemId);
  assert.equal(Array.from(items.values()).filter((item) => item.sourceActionId === "action-2").length, 1);
});

test("durable worker processes agent planning jobs while automation is paused", async () => {
  items.clear();
  workflows.clear();
  const workflow = new FakeWorkflow({
    ownerId: "writer-one",
    workspaceId: "writer-one",
    prompt: "",
    itemIds: [],
    status: "queued",
  });
  await workflow.save();
  FakeWorkerJobModel.job = {
    _id: "agent-job-1",
    type: "agent-workflow",
    entityId: workflow._id,
    payload: { phase: "plan", actionIds: [] },
    status: "queued",
    attemptCount: 0,
    maxAttempts: 5,
    runAt: new Date(Date.now() - 1000),
    lockedBy: "",
  };
  const worker = createWorker({
    JobModel: FakeWorkerJobModel,
    AgentWorkflowModel: FakeWorkflow,
    WorkspaceItemModel: FakeWorkspaceItem,
    BlogModel: { find: () => new FakeQuery([]) },
    NewsItemModel: { find: () => new FakeQuery([]) },
    workerId: "agent-worker-test",
    logger: { info() {}, error() {}, warn() {} },
  });

  assert.equal(await worker.processOneJob(new Date(), ["ingest-source", "agent-workflow"]), true);
  assert.equal(FakeWorkerJobModel.job.status, "succeeded");
  assert.equal(FakeWorkerJobModel.job.stage, "agent-plan");
  assert.equal(workflow.status, "completed");
  assert.ok(workflow.events.some((event) => event.type === "workflow.completed"));
});

test("vector retrieval ranks only records already authorized by the workspace queries", async () => {
  items.clear();
  const first = new FakeWorkspaceItem({
    ownerId: "writer-one", title: "First task", status: "open", tags: [], relatedPostIds: [],
  });
  const second = new FakeWorkspaceItem({
    ownerId: "writer-one", title: "Second task", status: "open", tags: [], relatedPostIds: [],
  });
  const privateTask = new FakeWorkspaceItem({
    ownerId: "writer-two", title: "Other writer task", status: "open", tags: [], relatedPostIds: [],
  });
  await Promise.all([first.save(), second.save(), privateTask.save()]);
  const previousProvider = process.env.AI_PROVIDER;
  const previousKey = process.env.GEMINI_API_KEY;
  const previousFetch = global.fetch;
  process.env.AI_PROVIDER = "gemini";
  process.env.GEMINI_API_KEY = "test-key";
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ embedding: { values: Array(768).fill(0.1) } }),
  });
  try {
    const context = await retrieveAgentContext({
      prompt: "compare editorial tasks",
      ownerId: "writer-one",
      WorkspaceItemModel: FakeWorkspaceItem,
      BlogModel: { find: () => new FakeQuery([]) },
      NewsItemModel: { find: () => new FakeQuery([]) },
      VectorChunkModel: {
        aggregate: async () => [{
          sourceType: "workspace_item",
          sourceId: second._id,
        }, {
          sourceType: "workspace_item",
          sourceId: privateTask._id,
        }],
      },
      logger: { warn() {} },
    });
    assert.equal(context.retrievalMode, "vector");
    assert.deepEqual(context.items.map((item) => item.id), [second._id, first._id]);
    assert.ok(context.items.every((item) => item.id !== privateTask._id));
  } finally {
    if (previousProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = previousProvider;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    global.fetch = previousFetch;
  }
});

test("concurrent workflow event writes receive unique replayable sequence IDs", async () => {
  workflows.clear();
  const workflow = new FakeWorkflow({
    ownerId: "writer-one",
    workspaceId: "writer-one",
    prompt: "concurrent event test",
    status: "planning",
  });
  await workflow.save();
  await Promise.all([
    appendWorkflowEvent(workflow, "event.first"),
    appendWorkflowEvent(workflow, "event.second"),
  ]);
  assert.equal(workflow.lastSequence, 2);
  assert.deepEqual(workflow.events.map((event) => event.sequence), [1, 2]);
});
