const { generateAgentPlan } = require("./planner");
const { retrieveAgentContext } = require("./retrieval");

const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"]);
const MAX_SAVED_EVENTS = 200;

async function appendWorkflowEvent(workflow, type, data = {}) {
  const WorkflowModel = workflow.constructor;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const previousSequence = workflow.lastSequence || 0;
    const sequence = previousSequence + 1;
    const event = { sequence, type, data, createdAt: new Date() };
    const filter = {
      _id: workflow._id,
      ...(previousSequence === 0
        ? { $or: [{ lastSequence: 0 }, { lastSequence: { $exists: false } }] }
        : { lastSequence: previousSequence }),
    };
    const result = await WorkflowModel.updateOne(filter, {
      $set: { lastSequence: sequence },
      $push: { events: { $each: [event], $slice: -MAX_SAVED_EVENTS } },
    });
    if (result.modifiedCount) {
      workflow.lastSequence = sequence;
      workflow.events.push(event);
      if (workflow.events.length > MAX_SAVED_EVENTS) {
        workflow.events.splice(0, workflow.events.length - MAX_SAVED_EVENTS);
      }
      if (typeof workflow.unmarkModified === "function") {
        workflow.unmarkModified("lastSequence");
        workflow.unmarkModified("events");
      }
      return event;
    }
    const latest = await WorkflowModel.findById(workflow._id);
    if (!latest) throw new Error("Cannot append an event to a missing workflow.");
    workflow.lastSequence = latest.lastSequence || 0;
    workflow.events = latest.events;
    if (typeof workflow.unmarkModified === "function") {
      workflow.unmarkModified("lastSequence");
      workflow.unmarkModified("events");
    }
  }
  throw new Error("Could not append a workflow event after concurrent updates.");
}

function safeErrorMessage(error) {
  return String(error && error.message ? error.message : "The workflow failed.")
    .replace(/[\r\n]/g, " ")
    .slice(0, 500);
}

async function findOwnedItem(WorkspaceItemModel, workflow, itemId) {
  return WorkspaceItemModel.findOne({ _id: itemId, ownerId: workflow.ownerId });
}

async function findVisiblePost(BlogModel, workflow, postId) {
  return BlogModel.findOne({
    _id: postId,
    $or: [{ status: "published" }, { authorId: workflow.ownerId }],
  });
}

async function executeAction({ workflow, action, models }) {
  const { WorkspaceItemModel, BlogModel } = models;
  const { ownerId } = workflow;
  if (action.type === "tag_workspace_item") {
    const item = await findOwnedItem(WorkspaceItemModel, workflow, action.input.itemId);
    if (!item) throw new Error("The task no longer exists in your workspace.");
    item.tags = Array.from(new Set([...(item.tags || []), ...action.input.tags])).slice(0, 12);
    await item.save();
    return { itemId: String(item._id), tags: item.tags };
  }

  if (action.type === "link_workspace_item_to_post") {
    const [item, post] = await Promise.all([
      findOwnedItem(WorkspaceItemModel, workflow, action.input.itemId),
      findVisiblePost(BlogModel, workflow, action.input.postId),
    ]);
    if (!item || !post) throw new Error("The task or visible story is no longer available.");
    item.relatedPostIds = Array.from(new Set([...(item.relatedPostIds || []), String(post._id)])).slice(0, 10);
    await item.save();
    return { itemId: String(item._id), postId: String(post._id), postTitle: post.title || post.publishedContent?.title || "" };
  }

  const existing = await WorkspaceItemModel.findOne({
    sourceWorkflowId: workflow._id,
    sourceActionId: action.id,
  });
  if (existing) {
    return { itemId: String(existing._id), title: existing.title, dueAt: existing.dueAt };
  }
  const relatedPostIds = [];
  for (const postId of action.input.relatedPostIds) {
    const post = await findVisiblePost(BlogModel, workflow, postId);
    if (!post) throw new Error("A linked story is no longer available.");
    relatedPostIds.push(String(post._id));
  }
  const task = new WorkspaceItemModel({
    workspaceId: ownerId,
    ownerId,
    createdBy: ownerId,
    type: "task",
    title: action.input.title,
    description: action.input.description,
    status: "open",
    tags: action.input.tags,
    relatedPostIds,
    dueAt: new Date(action.input.dueAt),
    sourceWorkflowId: workflow._id,
    sourceActionId: action.id,
  });
  try {
    await task.save();
  } catch (error) {
    if (error.code !== 11000) throw error;
    const duplicate = await WorkspaceItemModel.findOne({
      sourceWorkflowId: workflow._id,
      sourceActionId: action.id,
    });
    if (!duplicate) throw error;
    return { itemId: String(duplicate._id), title: duplicate.title, dueAt: duplicate.dueAt };
  }
  return { itemId: String(task._id), title: task.title, dueAt: task.dueAt };
}

async function processAgentWorkflowJob({
  workflowId,
  phase,
  actionIds = [],
  models,
  logger = console,
}) {
  const workflow = await models.AgentWorkflowModel.findById(workflowId);
  if (!workflow) {
    const error = new Error("Agent workflow not found.");
    error.permanent = true;
    throw error;
  }
  if (TERMINAL_STATUSES.has(workflow.status)) return { skipped: true };

  if (phase === "plan") {
    if (!["queued", "planning"].includes(workflow.status)) return { skipped: true };
    if (workflow.status === "queued") {
      const transition = await models.AgentWorkflowModel.updateOne(
        { _id: workflow._id, status: "queued" },
        { $set: { status: "planning" } }
      );
      if (!transition.modifiedCount) return { skipped: true };
    }
    const planningWorkflow = await models.AgentWorkflowModel.findById(workflow._id);
    if (!planningWorkflow || planningWorkflow.status !== "planning") return { skipped: true };
    await appendWorkflowEvent(planningWorkflow, "workflow.started");
    const context = await retrieveAgentContext({
      prompt: planningWorkflow.prompt,
      ownerId: planningWorkflow.ownerId,
      itemIds: planningWorkflow.itemIds || [],
      ...models,
      logger,
    });
    await appendWorkflowEvent(planningWorkflow, "retrieval.completed", {
      taskCount: context.items.length,
      storyCount: context.posts.length,
      sourceCount: context.newsItems.length,
      retrievalMode: context.retrievalMode,
    });
    let generated;
    try {
      generated = await generateAgentPlan({
        prompt: planningWorkflow.prompt,
        context,
        providerConfig: models.providerConfig,
      });
    } catch (planError) {
      const errorMessage = String(planError.message || planError);
      const isQuota = planError.status === 429 || planError.retryable === true;
      const isPermanent = planError.permanent === true;
      logger.error(
        `Agent workflow ${planningWorkflow._id} planning failed: ${errorMessage}${
          isQuota ? " [QUOTA/429]" : ""
        }${isPermanent ? " [PERMANENT]" : ""}`
      );
      await models.AgentWorkflowModel.updateOne(
        { _id: planningWorkflow._id, status: "planning" },
        {
          $set: {
            status: isPermanent ? "failed" : "planning",
            error: isPermanent
              ? errorMessage.slice(0, 1000)
              : `Planning attempt failed, will retry: ${errorMessage.slice(0, 500)}`,
          },
        }
      );
      await appendWorkflowEvent(planningWorkflow, "planning.failed", {
        error: errorMessage,
        quota: isQuota,
        permanent: isPermanent,
        httpStatus: planError.status || null,
      });
      const error = new Error(errorMessage);
      error.permanent = isPermanent;
      error.retryable = isQuota;
      error.status = planError.status || null;
      throw error;
    }
    const status = generated.plan.actions.length ? "awaiting_approval" : "completed";
    const transition = await models.AgentWorkflowModel.updateOne(
      { _id: planningWorkflow._id, status: "planning" },
      {
        $set: {
          plan: generated.plan,
          provider: generated.provider,
          model: generated.model,
          promptVersion: generated.promptVersion,
          status,
          error: "",
        },
      }
    );
    if (!transition.modifiedCount) return { skipped: true };
    const plannedWorkflow = await models.AgentWorkflowModel.findById(planningWorkflow._id);
    if (!plannedWorkflow) return { skipped: true };
    await appendWorkflowEvent(plannedWorkflow, "plan.ready", {
      summary: generated.plan.summary,
      actionCount: generated.plan.actions.length,
      actions: generated.plan.actions,
      provider: generated.provider,
      model: generated.model,
    });
    if (!generated.plan.actions.length) {
      await appendWorkflowEvent(plannedWorkflow, "workflow.completed", { message: "No changes were required." });
    }
    return { status: plannedWorkflow.status };
  }

  if (phase !== "execute" || workflow.status !== "executing") {
    return { skipped: true };
  }
  const selectedIds = new Set(actionIds);
  const approvedActions = workflow.plan.actions.filter(
    (action) => selectedIds.has(action.id) && action.status === "approved"
  );
  let actionFailed = false;
  for (const action of approvedActions) {
    await appendWorkflowEvent(workflow, "action.started", {
      actionId: action.id,
      actionType: action.type,
    });
    try {
      action.result = await executeAction({ workflow, action, models });
      action.status = "succeeded";
      await workflow.save();
      await appendWorkflowEvent(workflow, "action.completed", {
        actionId: action.id,
        actionType: action.type,
        result: action.result,
      });
    } catch (error) {
      actionFailed = true;
      action.status = "failed";
      action.result = { error: safeErrorMessage(error) };
      await workflow.save();
      await appendWorkflowEvent(workflow, "action.failed", {
        actionId: action.id,
        actionType: action.type,
        error: action.result.error,
      });
      logger.error(`Agent workflow ${workflow._id} action ${action.id} failed: ${error.message}`);
    }
  }
  workflow.status = actionFailed ? "failed" : "completed";
  workflow.error = actionFailed ? "One or more approved actions could not be completed." : "";
  await workflow.save();
  await appendWorkflowEvent(
    workflow,
    actionFailed ? "workflow.failed" : "workflow.completed",
    actionFailed ? { error: workflow.error } : { completedActions: approvedActions.length }
  );
  return { status: workflow.status };
}

module.exports = {
  appendWorkflowEvent,
  executeAction,
  processAgentWorkflowJob,
  safeErrorMessage,
};
