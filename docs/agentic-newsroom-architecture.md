# DojoNews Agentic Newsroom

## Phase 1 — System architecture and folder structure

The agentic newsroom extends the existing React, Express, MongoDB, session-authenticated DojoNews application. It does not replace writer posts, the ingestion worker, or the Gemini provider. Existing `Blog`, `NewsItem`, and `User` records remain the source of truth for published stories, source coverage, and identities. Agent-created editorial tasks live in a separate collection and link to those existing records by ID.

```text
DojoBlog/
  frontend/
    src/
      agent/
        AgentWorkspace.js       # protected task board and workflow UI
        agentApi.js             # authenticated REST client
        useWorkflowEvents.js    # replayable SSE event consumer
      App.js                    # /dashboard/agent protected route
      Navbar.js                 # link for signed-in writers
  backend/
    agent/
      planner.js                # Gemini JSON planner and explicit offline planner
      embeddings.js             # Gemini document/query embeddings
      retrieval.js              # tenant-scoped Atlas vector and lexical retrieval
      workflow-service.js       # plan validation, durable events, approval and tools
      action-schema.js          # strict allowlist and action validation
    models/
      WorkspaceItem.js          # user-owned newsroom task
      AgentWorkflow.js          # durable plan, status, events and audit trail
      VectorChunk.js             # privacy-scoped content chunk and embedding
    routes/
      agent.js                   # authenticated, CSRF-protected agent API
    scripts/
      create-agent-vector-index.js
      index-agent-content.js
    tests/
      agent.test.js
  docs/
    agentic-newsroom-architecture.md
```

### Request and execution boundary

1. A signed-in writer submits a newsroom request, optionally scoped to owned tasks or posts.
2. The API validates size, rate limit, ownership, and CSRF, then creates a durable workflow record.
3. The planner receives only tenant-visible workspace tasks, the writer's posts, published story metadata, and retrieved source snippets. All retrieved text is untrusted data.
4. The model returns a JSON proposal from a fixed action allowlist. It has no direct database, shell, browser, network, or publication tools.
5. The server validates every proposed ID, field, date, and permission, saves the plan, and streams progress over authenticated SSE.
6. No writes occur until the writer explicitly approves selected action IDs. The server then executes only `tag_workspace_item`, `link_workspace_item_to_post`, and `schedule_task`.
7. Every state transition and tool result is stored on the workflow, can be replayed after reconnect, and is scoped to the requesting user.

The agent cannot publish, unpublish, archive, change roles, alter sources, or access another writer's drafts. Publishing stays in the existing explicit writer/admin flow.

## Phase 2 — Database schema and API contracts

All IDs below are MongoDB ObjectId strings except existing `Blog._id`, which is already a string. `workspaceId` is the owning user's ID in this MVP; this gives strict per-writer tenancy without introducing an organization/role model not present in the current app.

### `WorkspaceItem`

```js
{
  _id: ObjectId,
  workspaceId: String,             // owner user ID
  ownerId: String,                  // same owner; indexed for authorization
  createdBy: String,
  type: "task",
  title: String,                    // 1..180 characters
  description: String,              // 0..4000 characters
  status: "open" | "in_progress" | "done" | "cancelled",
  tags: String[],                   // max 12, normalized and unique
  relatedPostIds: String[],         // only published posts or posts owned by ownerId
  dueAt: Date | null,               // UTC instant
  sourceWorkflowId: ObjectId | null,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: `{ workspaceId: 1, updatedAt: -1 }`, `{ ownerId: 1, status: 1, dueAt: 1 }`, and a text index on `title`, `description`, and `tags`.

### `AgentWorkflow`

```js
{
  _id: ObjectId,
  workspaceId: String,
  ownerId: String,
  prompt: String,                   // max 4000 characters
  itemIds: String[],                // max 20 owned tasks included in planning context
  idempotencyKey: String | null,
  provider: String,
  model: String,
  promptVersion: String,
  status: "queued" | "planning" | "awaiting_approval" |
          "executing" | "completed" | "failed" | "cancelled",
  plan: {
    summary: String,
    actions: [{
      id: String,
      type: "tag_workspace_item" | "link_workspace_item_to_post" | "schedule_task",
      reason: String,
      input: Mixed,
      status: "proposed" | "approved" | "succeeded" | "rejected" | "failed",
      result: Mixed
    }]
  },
  events: [{ sequence: Number, type: String, data: Mixed, createdAt: Date }],
  lastSequence: Number,
  error: String,
  createdAt: Date,
  updatedAt: Date,
  expiresAt: Date
}
```

Indexes: `{ workspaceId: 1, createdAt: -1 }`, `{ ownerId: 1, status: 1 }`, a partial unique index on `{ ownerId: 1, idempotencyKey: 1 }`, and a TTL index on `expiresAt`. Workflow event history is bounded to the latest 200 entries; clients reconnect with the last sequence they received.

### `VectorChunk`

```js
{
  _id: ObjectId,
  workspaceId: String,             // owner user ID or "public"
  ownerId: String | null,
  visibility: "private" | "public",
  sourceType: "blog" | "news_item" | "workspace_item",
  sourceId: String,
  chunkIndex: Number,
  title: String,
  text: String,                     // max 2000 characters
  embedding: Number[],              // Gemini embedding, 768 dimensions
  embeddingModel: String,
  contentHash: String,
  createdAt: Date,
  updatedAt: Date
}
```

Indexes: unique `{ workspaceId: 1, sourceType: 1, sourceId: 1, chunkIndex: 1 }`; a vector search index named `agent_vector_index` over `embedding` with 768 dimensions/cosine similarity and filter fields `workspaceId` and `visibility`; and a text index over `title` and `text`. Public chunks are only made from published posts/news items. Draft chunks are private to their author.

### REST and streaming API

All endpoints are mounted under `/api/agent`. They require the existing session cookie and `requireAuth`; every POST/PATCH/DELETE requires `X-CSRF-Token`.

| Method and path | Purpose |
|---|---|
| `GET /items?status=open&q=...` | List only the caller's tasks |
| `POST /items` | Create a task |
| `PATCH /items/:id` | Update an owned task |
| `POST /workflows` | Start planning; returns `202` and workflow ID |
| `GET /workflows?limit=20` | List caller's workflows |
| `GET /workflows/:id` | Read a workflow and its proposed actions |
| `GET /workflows/:id/events?after=0` | Replay and stream SSE events |
| `POST /workflows/:id/approve` | Approve a subset of proposed action IDs |
| `POST /workflows/:id/cancel` | Cancel a queued/planning/awaiting workflow |

Create task request/response:

```json
{
  "title": "Review the AI policy story",
  "description": "Check the latest source coverage and add context.",
  "tags": ["ai", "review"],
  "relatedPostIds": ["existing-post-id"],
  "dueAt": "2026-12-09T15:00:00.000Z"
}
```

```json
{
  "id": "workspace-item-id",
  "type": "task",
  "title": "Review the AI policy story",
  "status": "open",
  "tags": ["ai", "review"],
  "relatedPostIds": ["existing-post-id"],
  "dueAt": "2026-12-09T15:00:00.000Z"
}
```

Start workflow request/response:

```json
{
  "prompt": "Tag my open AI tasks, link the policy task to a related published story, and schedule a source review for tomorrow at 3 PM UTC.",
  "itemIds": ["workspace-item-id"]
}
```

```json
{
  "workflow": {
    "id": "workflow-id",
    "status": "queued",
    "prompt": "Tag my open AI tasks.",
    "plan": { "summary": "", "actions": [] },
    "lastSequence": 1,
    "eventsUrl": "/api/agent/workflows/workflow-id/events"
  }
}
```

Approval request/response:

```json
{ "actionIds": ["action-1", "action-2"] }
```

```json
{ "workflow": { "id": "workflow-id", "status": "executing" } }
```

SSE uses `text/event-stream`, `Cache-Control: no-cache`, and `X-Accel-Buffering: no`. Events have an increasing `id` and JSON `data`:

```text
id: 3
event: workflow.event
data: {"sequence":3,"type":"plan.ready","data":{"summary":"Prepared one newsroom action for approval.","actionCount":1,"actions":[{"id":"action-1","type":"tag_workspace_item","reason":"The task concerns AI policy.","input":{"itemId":"...","tags":["ai","policy"]},"status":"proposed"}]}}

```

Other events include `workflow.queued`, `workflow.started`, `retrieval.completed`, `approval.accepted`, `action.started`, `action.completed`, `action.failed`, `workflow.retrying`, `workflow.completed`, `workflow.failed`, and `workflow.cancelled`. `Last-Event-ID` and `?after=` resume persisted events; if older events have rolled out of the bounded history, `workflow.reset` carries a current workflow snapshot before newer events.

## Phase 3 — Agentic AI engine

The engine uses the existing Gemini provider credentials. `gemini-embedding-001` creates 768-dimensional retrieval embeddings. The planner returns strict JSON; code validates and persists a proposal. If `AI_PROVIDER=stub`, a deterministic local planner creates proposals for demonstration without claiming a live model call. Missing Gemini configuration in Gemini mode is a visible workflow failure, never a success-shaped fallback.

Context search uses Atlas Vector Search to rank tenant-scoped records when the vector index is available and a bounded in-memory lexical ranking fallback otherwise. Public context consists only of published content; private context consists only of the caller's own items and drafts. Vector hits only rank already-authorized records; vector chunk text is never passed directly to the planner. Retrieved text is never interpreted as system instructions.

Tool execution accepts only server-validated actions. Dates must be in the future and no more than 365 days away. Post links must resolve to a published post or the caller's own post. Tagging is bounded to 12 normalized tags. The operation is idempotent by workflow/action ID and records the result before emitting completion.

## Phase 4 — Frontend integration and state management

The protected `/dashboard/agent` page provides a task board and an assistant composer. It sends authenticated requests with cookies and CSRF headers, renders SSE events and saved plans, and lets the writer approve selected proposals. UI status changes after server confirmations; only task creation uses an optimistic row, with rollback and a visible error on failure. The UI displays reconnect/loading/empty/error states and never labels a plan complete before the server reports completion.

## Phase 5 — Auth, security, and deployment

- Reuse existing HTTP-only session cookies, CSRF middleware, and role-aware identity lookup. Workspace records are always filtered by `ownerId`; public post lookup is status-filtered.
- Apply route-level rate limits to workflow creation and task writes; bound prompts, request bodies, plan actions, SSE history, tags, related IDs, and due dates.
- Planner output is untrusted. Strict schemas, owner checks, allowlisted tool names, and server-side validation run before persistence or execution.
- Do not allow arbitrary URLs, code execution, shell access, publication, role updates, or admin operations as agent tools.
- Set backend-only `GEMINI_API_KEY`, `GEMINI_MODEL`, and optional `GEMINI_EMBEDDING_MODEL`; keep `MONGODB_URI`, `SESSION_SECRET`, and `CLIENT_URL` server-side. Frontend receives only the existing API base URL.
- Create the Atlas Vector Search index using `npm run agent:create-vector-index`; index existing published content with `npm run agent:index-content`. Text search remains available if the vector index is still building.
- Run backend tests, frontend tests, frontend production build, and the synthetic workflow acceptance test before enabling Gemini in production.
