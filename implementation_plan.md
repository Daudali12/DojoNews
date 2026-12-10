# Implementation Plan: Custom Agent Workflow Button with Real-time Updates

## Overview
Add a custom button to the Admin Panel's "jobs" tab that allows admins to run the agent workflow, with an approval step before execution, and real-time status updates via Server-Sent Events (SSE).

## Current State Analysis

### Backend Capabilities (already exist):
1. **`POST /api/admin/automation/run-now`** - Triggers pipeline (source + candidate jobs), but only if `automation.enabled` is true
2. **`POST /api/agent/workflows`** - Create new agent workflow (requires `prompt` and optional `itemIds`)
3. **`GET /api/agent/workflows/:id/events`** - SSE endpoint for real-time workflow event stream
4. **`POST /api/agent/workflows/:id/approve`** - Approve workflow actions (requires `actionIds`)
5. **`POST /api/agent/workflows/:id/cancel`** - Cancel workflow
6. **Job types**: `ingest-source`, `generate-post`, and `agent-workflow`

### Frontend State (already in AdminSources.jsx):
- `runPipelineStatus` state for pipeline running indicator
- `jobStatusFilter`, `jobsPage`, `jobsPages` for job listing
- `retryJob`, `retryAllJobs` functions
- Polling mechanism for job alerts (30s interval)

### What's Missing:
1. Agent workflow creation and approval UI in AdminSources
2. Real-time SSE integration for workflow status
3. Custom button replacing/h supplementing "Test pipeline"

## Implementation Plan

### Phase 1: Backend - Add Agent Workflow Run-Without-Approval Endpoint
**File**: `backend/routes/agent.js`
- Add new endpoint `POST /api/agent/workflows/run` that:
  - Bypasses the approval step (directly enqueues phase "execute" or "plan")
  - Returns workflow ID for SSE tracking
  - Logs the action for audit

### Phase 2: Frontend - Add Agent Workflow UI Components
**File**: `frontend/src/pages/AdminSources.jsx`
- Add state for: `agentWorkflow`, `agentWorkflowEvents`, `agentRunning`
- Add functions: `createAgentWorkflow`, `handleApprove`, `handleCancel`, `subscribeToWorkflowEvents`
- Replace/ supplement the "Test pipeline" button with "Run Agent Workflow" button
- Add SSE-based real-time status updates in the "jobs" tab

### Phase 3: Frontend - Update Jobs Tab UI
- Add agent workflow status display alongside existing jobs
- Show real-time event stream for active workflows
- Add visual distinction for agent workflow jobs

### Phase 4: Testing & Build Verification
- Run `npm run build` to verify compilation
- Manual testing of the new button functionality

## Detailed Changes

### 1. Backend: `backend/routes/agent.js`
Add new route after the existing `/workflows/:id/cancel` route:
```javascript
router.post("/workflows/run", requireAuth, requireCsrf, workflowLimiter, async (req, res) => {
  // Create workflow with prompt to run agent
  // Directly queue phase "plan", then on approval, queue "execute"
  // Or directly queue "execute" if bypassing approval
});
```

### 2. Frontend: AdminSources.jsx modifications
- Add new state variables for agent workflow
- Create `runAgentWorkflow` function that:
  1. Shows confirmation dialog
  2. Calls `/api/agent/workflows` to create workflow
  3. Subscribes to SSE events for real-time updates
  4. Updates UI with status
- Modify the "jobs" tab to display agent workflow status
- Add "Run Agent Workflow" button in the admin panel header or jobs section

### 3. SSE Integration
- Use `EventSource` to connect to `/api/agent/workflows/{id}/events`
- Update `agentWorkflowEvents` state on each event
- Show event timeline with types: `workflow.queued`, `workflow.plan-complete`, `approval.accepted`, `workflow.executing`, `workflow.completed`, `workflow.failed`

### 4. UI/UX Design
- Button labeled "Run Agent Workflow" 
- Confirmation modal: "This will create and execute an agent workflow. Approve specific actions before execution?"
- Real-time status panel showing:
  - Current phase (plan/execute)
  - Last event type and timestamp
  - Success/failure status
- Inline notifications for workflow completion

## Success Criteria
1. Build compiles successfully (`npm run build`)
2. Admin panel has "Run Agent Workflow" button visible for admin users
3. Clicking the button creates an agent workflow and shows real-time updates
4. Workflow events are visible in the jobs tab
5. No existing functionality is broken