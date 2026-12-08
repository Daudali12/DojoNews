const ACTION_TYPES = new Set([
  "tag_workspace_item",
  "link_workspace_item_to_post",
  "schedule_task",
]);

const ACTION_FIELDS = {
  tag_workspace_item: new Set(["itemId", "tags"]),
  link_workspace_item_to_post: new Set(["itemId", "postId"]),
  schedule_task: new Set(["title", "description", "dueAt", "tags", "relatedPostIds"]),
};

function invalid(message) {
  const error = new Error(message);
  error.permanent = true;
  return error;
}

function normalizeTags(value) {
  if (!Array.isArray(value) || value.length > 12) {
    throw invalid("Agent tags must be an array of at most 12 values.");
  }
  const tags = value.map((tag) => {
    if (typeof tag !== "string" || !tag.trim() || tag.trim().length > 40) {
      throw invalid("Each agent tag must contain 1 to 40 characters.");
    }
    return tag.trim().toLowerCase();
  });
  return Array.from(new Set(tags));
}

function normalizeInput(action, context, now = new Date()) {
  if (!action || typeof action !== "object" || Array.isArray(action)) {
    throw invalid("The agent returned an invalid action.");
  }
  if (!ACTION_TYPES.has(action.type)) {
    throw invalid("The agent proposed an unsupported action.");
  }
  if (typeof action.reason !== "string" || action.reason.trim().length < 5 || action.reason.length > 500) {
    throw invalid("Each proposed action needs a clear reason.");
  }
  const allowedFields = ACTION_FIELDS[action.type];
  if (
    !action.input ||
    typeof action.input !== "object" ||
    Array.isArray(action.input) ||
    Object.keys(action.input).some((key) => !allowedFields.has(key))
  ) {
    throw invalid("The agent returned invalid action fields.");
  }

  const input = action.input;
  if (action.type === "tag_workspace_item") {
    const item = context.items.find((candidate) => candidate.id === input.itemId);
    if (!item) throw invalid("The proposed task is outside this workspace.");
    return { itemId: item.id, tags: normalizeTags(input.tags) };
  }

  if (action.type === "link_workspace_item_to_post") {
    const item = context.items.find((candidate) => candidate.id === input.itemId);
    const post = context.posts.find((candidate) => candidate.id === input.postId);
    if (!item || !post) throw invalid("The proposed task or story is outside this workspace.");
    return { itemId: item.id, postId: post.id };
  }

  if (
    typeof input.title !== "string" ||
    !input.title.trim() ||
    input.title.trim().length > 180 ||
    (input.description !== undefined &&
      (typeof input.description !== "string" || input.description.length > 4000))
  ) {
    throw invalid("Scheduled tasks need a title of 1 to 180 characters and a description under 4,000 characters.");
  }
  const dueAt = new Date(input.dueAt);
  if (
    typeof input.dueAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(input.dueAt) ||
    Number.isNaN(dueAt.getTime()) ||
    dueAt <= now ||
    dueAt.getTime() > now.getTime() + 365 * 24 * 60 * 60 * 1000
  ) {
    throw invalid("Scheduled tasks must have a due date within the next 365 days.");
  }
  const relatedPostIds = input.relatedPostIds === undefined ? [] : input.relatedPostIds;
  if (
    !Array.isArray(relatedPostIds) ||
    relatedPostIds.length > 10 ||
    relatedPostIds.some((id) => !context.posts.some((post) => post.id === id))
  ) {
    throw invalid("Scheduled tasks can link only to visible newsroom stories.");
  }
  return {
    title: input.title.trim(),
    description: (input.description || "").trim(),
    dueAt: dueAt.toISOString(),
    tags: input.tags === undefined ? [] : normalizeTags(input.tags),
    relatedPostIds: Array.from(new Set(relatedPostIds)),
  };
}

function normalizePlan(plan, context, now = new Date()) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
    throw invalid("The agent returned an invalid plan.");
  }
  if (
    typeof plan.summary !== "string" ||
    plan.summary.trim().length < 5 ||
    plan.summary.length > 1000 ||
    !Array.isArray(plan.actions) ||
    plan.actions.length > 8
  ) {
    throw invalid("The agent plan must have a summary and no more than eight actions.");
  }

  const seen = new Set();
  const actions = plan.actions.map((action) => {
    const input = normalizeInput(action, context, now);
    const key = `${action.type}:${JSON.stringify(input)}`;
    if (seen.has(key)) throw invalid("The agent proposed a duplicate action.");
    seen.add(key);
    return {
      id: `action-${seen.size}`,
      type: action.type,
      reason: action.reason.trim(),
      input,
      status: "proposed",
      result: null,
    };
  });
  return { summary: plan.summary.trim(), actions };
}

module.exports = { normalizePlan, normalizeTags };
