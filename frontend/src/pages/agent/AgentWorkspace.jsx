import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { agentRequest } from "../../agent/agentApi";
import useWorkflowEvents from "../../agent/useWorkflowEvents";

const activeStatuses = new Set(["queued", "planning", "awaiting_approval", "executing"]);

function workflowLabel(status) {
  return String(status || "unknown").replace(/_/g, " ");
}

function AgentWorkspace() {
  const { csrfToken } = useAuth();
  const [items, setItems] = useState([]);
  const [workflows, setWorkflows] = useState([]);
  const [selectedWorkflow, setSelectedWorkflow] = useState(null);
  const [selectedItems, setSelectedItems] = useState([]);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [prompt, setPrompt] = useState("");
  const [approvalIds, setApprovalIds] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingTask, setSavingTask] = useState(false);
  const [runningAgent, setRunningAgent] = useState(false);

  const refreshWorkspace = useCallback(async () => {
    const [itemResult, workflowResult] = await Promise.all([
      agentRequest("/items?limit=50"),
      agentRequest("/workflows?limit=20"),
    ]);
    setItems(itemResult.items);
    setWorkflows(workflowResult.workflows);
    return workflowResult.workflows;
  }, []);

  useEffect(() => {
    let active = true;
    refreshWorkspace()
      .then(async (workflowList) => {
        if (active && workflowList.length) {
          const result = await agentRequest(`/workflows/${encodeURIComponent(workflowList[0].id)}`);
          if (active) setSelectedWorkflow(result.workflow);
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshWorkspace]);

  const onWorkflowEvent = useCallback((event) => {
    if (event.type === "workflow.reset") {
      agentRequest(`/workflows/${encodeURIComponent(selectedWorkflow?.id || "")}`)
        .then(({ workflow }) => {
          setSelectedWorkflow(workflow);
          setApprovalIds(workflow.plan.actions
            .filter((action) => action.status === "proposed")
            .map((action) => action.id));
        })
        .catch((requestError) => setError(requestError.message));
    }
    if (event.type === "plan.ready") {
      agentRequest(`/workflows/${encodeURIComponent(selectedWorkflow?.id || "")}`)
        .then(({ workflow }) => {
          setSelectedWorkflow(workflow);
          setApprovalIds(workflow.plan.actions
            .filter((action) => action.status === "proposed")
            .map((action) => action.id));
          return refreshWorkspace();
        })
        .catch((requestError) => setError(requestError.message));
    }
    if (event.type === "action.completed" || event.type === "workflow.completed") {
      refreshWorkspace().catch((requestError) => setError(requestError.message));
      if (event.type === "workflow.completed") {
        agentRequest(`/workflows/${encodeURIComponent(selectedWorkflow?.id || "")}`)
          .then(({ workflow }) => setSelectedWorkflow(workflow))
          .catch((requestError) => setError(requestError.message));
      }
    }
    if (event.type === "workflow.failed") {
      agentRequest(`/workflows/${encodeURIComponent(selectedWorkflow?.id || "")}`)
        .then(({ workflow }) => setSelectedWorkflow(workflow))
        .catch((requestError) => setError(requestError.message));
    }
  }, [refreshWorkspace, selectedWorkflow]);

  const { events, connection, error: streamError } = useWorkflowEvents(selectedWorkflow, onWorkflowEvent);

  const createTask = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const title = taskTitle.trim();
    if (!title) {
      setError("Add a task title.");
      return;
    }
    const optimisticId = `pending-${Date.now()}`;
    const optimisticItem = {
      id: optimisticId,
      title,
      description: taskDescription.trim(),
      status: "open",
      tags: [],
      relatedPostIds: [],
      dueAt: null,
    };
    setItems((current) => [optimisticItem, ...current]);
    setSavingTask(true);
    try {
      const savedItem = await agentRequest("/items", {
        method: "POST",
        csrfToken,
        body: JSON.stringify({
          title,
          description: taskDescription.trim(),
          tags: [],
          relatedPostIds: [],
        }),
      });
      setItems((current) => current.map((item) => item.id === optimisticId ? savedItem : item));
      setTaskTitle("");
      setTaskDescription("");
      setNotice("Editorial task added to your workspace.");
    } catch (requestError) {
      setItems((current) => current.filter((item) => item.id !== optimisticId));
      setError(requestError.message);
    } finally {
      setSavingTask(false);
    }
  };

  const updateTaskStatus = async (item, status) => {
    setError("");
    try {
      const savedItem = await agentRequest(`/items/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        csrfToken,
        body: JSON.stringify({ status }),
      });
      setItems((current) => current.map((candidate) => candidate.id === item.id ? savedItem : candidate));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const runAgent = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!prompt.trim()) {
      setError("Describe what you want the newsroom assistant to do.");
      return;
    }
    setRunningAgent(true);
    try {
      const result = await agentRequest("/workflows", {
        method: "POST",
        csrfToken,
        headers: { "Idempotency-Key": `workflow-${Date.now()}` },
        body: JSON.stringify({ prompt: prompt.trim(), itemIds: selectedItems }),
      });
      const workflow = result.workflow;
      setSelectedWorkflow(workflow);
      setApprovalIds([]);
      setWorkflows((current) => [workflow, ...current.filter((entry) => entry.id !== workflow.id)]);
      setPrompt("");
      setNotice("Request queued. Review the proposed actions before anything is changed.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setRunningAgent(false);
    }
  };

  const approveActions = async () => {
    setError("");
    try {
      const result = await agentRequest(
        `/workflows/${encodeURIComponent(selectedWorkflow.id)}/approve`,
        {
          method: "POST",
          csrfToken,
          body: JSON.stringify({ actionIds: approvalIds }),
        }
      );
      setSelectedWorkflow(result.workflow);
      setWorkflows((current) => current.map((workflow) =>
        workflow.id === result.workflow.id ? result.workflow : workflow
      ));
      setNotice("Approved actions are running.");
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const cancelWorkflow = async () => {
    setError("");
    try {
      const result = await agentRequest(
        `/workflows/${encodeURIComponent(selectedWorkflow.id)}/cancel`,
        { method: "POST", csrfToken, body: JSON.stringify({}) }
      );
      setSelectedWorkflow(result.workflow);
      setWorkflows((current) => current.map((workflow) =>
        workflow.id === result.workflow.id ? result.workflow : workflow
      ));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const selectWorkflow = async (workflowId) => {
    setError("");
    try {
      const result = await agentRequest(`/workflows/${encodeURIComponent(workflowId)}`);
      setSelectedWorkflow(result.workflow);
      setApprovalIds(result.workflow.plan.actions
        .filter((action) => action.status === "proposed")
        .map((action) => action.id));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const proposedActions = useMemo(
    () => selectedWorkflow?.plan?.actions?.filter((action) => action.status === "proposed") || [],
    [selectedWorkflow]
  );

  return (
    <main className="writer-dashboard agent-workspace">
      <header className="writer-dashboard-header">
        <div>
          <p className="eyebrow">EDITORIAL WORKSPACE</p>
          <h1>Newsroom assistant</h1>
          <p>Organize your work and prepare safe, reviewable editorial actions.</p>
        </div>
        <Link className="primary-link" to="/dashboard/posts">My stories</Link>
      </header>

      {error && <p className="form-error" role="alert">{error}</p>}
      {streamError && <p className="form-error" role="alert">{streamError}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <section className="agent-grid">
        <div className="agent-panel">
          <h2>Editorial tasks</h2>
          <form className="agent-task-form" onSubmit={createTask}>
            <label htmlFor="agent-task-title">New task</label>
            <input
              id="agent-task-title"
              disabled={loading || savingTask}
              maxLength={180}
              onChange={(event) => setTaskTitle(event.target.value)}
              placeholder="e.g. Review source coverage"
              value={taskTitle}
            />
            <label htmlFor="agent-task-description">Details (optional)</label>
            <textarea
              id="agent-task-description"
              disabled={loading || savingTask}
              maxLength={4000}
              onChange={(event) => setTaskDescription(event.target.value)}
              rows={3}
              value={taskDescription}
            />
            <button className="primary-link" disabled={loading || savingTask} type="submit">
              {savingTask ? "Adding task..." : "Add task"}
            </button>
          </form>

          {loading ? (
            <p role="status">Loading your editorial tasks...</p>
          ) : items.length ? (
            <ul className="agent-task-list">
              {items.map((item) => (
                <li className="agent-task" key={item.id}>
                  <label className="agent-task-select">
                    <input
                      aria-label={`Include ${item.title} in assistant request`}
                      checked={selectedItems.includes(item.id)}
                      disabled={item.id.startsWith("pending-")}
                      onChange={(event) => setSelectedItems((current) =>
                        event.target.checked
                          ? [...current, item.id]
                          : current.filter((id) => id !== item.id)
                      )}
                      type="checkbox"
                    />
                    <span>
                      <strong>{item.title}</strong>
                      {item.description && <small>{item.description}</small>}
                      {item.tags?.length > 0 && <small>Tags: {item.tags.join(", ")}</small>}
                    </span>
                  </label>
                  <div className="agent-task-controls">
                    <span className={`agent-status agent-status-${item.status}`}>{workflowLabel(item.status)}</span>
                    {item.status !== "done" && item.status !== "cancelled" && (
                      <button
                        disabled={item.id.startsWith("pending-")}
                        onClick={() => updateTaskStatus(item, item.status === "open" ? "in_progress" : "done")}
                        type="button"
                      >
                        {item.status === "open" ? "Start" : "Complete"}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="agent-empty">No editorial tasks yet. Add one or ask the assistant to schedule it.</p>
          )}
        </div>

        <div className="agent-panel">
          <h2>Ask the newsroom assistant</h2>
          <p className="agent-help">
            Requests create proposals only. You choose which tagging, story-linking, or scheduling actions to approve.
          </p>
          <form className="agent-prompt-form" onSubmit={runAgent}>
            <label htmlFor="agent-prompt">What should the assistant prepare?</label>
            <textarea
              id="agent-prompt"
              disabled={loading || runningAgent}
              maxLength={4000}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="Describe the actions you want the assistant to prepare"
              rows={5}
              value={prompt}
            />
            <button className="primary-link" disabled={loading || runningAgent} type="submit">
              {runningAgent ? "Queueing request..." : "Prepare actions"}
            </button>
          </form>
          {selectedItems.length > 0 && (
            <p className="agent-help">{selectedItems.length} task{selectedItems.length === 1 ? "" : "s"} selected for context.</p>
          )}
        </div>
      </section>

      <section className="agent-panel agent-workflow-panel">
        <div className="agent-section-heading">
          <div>
            <h2>Assistant workflow</h2>
            <p>Review saved requests and their real-time progress.</p>
          </div>
          {selectedWorkflow && (
            <span className={`agent-status agent-status-${selectedWorkflow.status}`}>
              {workflowLabel(selectedWorkflow.status)}
            </span>
          )}
        </div>
        <div className="agent-workflow-layout">
          <div className="agent-workflow-list" aria-label="Recent workflows">
            {workflows.length ? workflows.map((workflow) => (
              <button
                aria-pressed={selectedWorkflow?.id === workflow.id}
                className="agent-workflow-choice"
                key={workflow.id}
                onClick={() => selectWorkflow(workflow.id)}
                type="button"
              >
                <span>{workflow.prompt}</span>
                <small>{workflowLabel(workflow.status)}</small>
              </button>
            )) : <p className="agent-empty">No assistant workflows yet.</p>}
          </div>
          <div className="agent-workflow-detail">
            {!selectedWorkflow ? (
              <p className="agent-empty">Choose a workflow or prepare a request to begin.</p>
            ) : (
              <>
                <p className="agent-workflow-prompt">{selectedWorkflow.prompt}</p>
                {activeStatuses.has(selectedWorkflow.status) && (
                  <p className="agent-help" role="status">
                    Live updates: {connection === "idle" ? "waiting" : connection}
                  </p>
                )}
                {selectedWorkflow.plan?.summary && (
                  <p className="agent-plan-summary">{selectedWorkflow.plan.summary}</p>
                )}
                {proposedActions.length > 0 && (
                  <div className="agent-proposals">
                    <h3>Proposed actions — approval required</h3>
                    {proposedActions.map((action) => (
                      <label className="agent-proposal" key={action.id}>
                        <input
                          checked={approvalIds.includes(action.id)}
                          onChange={(event) => setApprovalIds((current) =>
                            event.target.checked
                              ? [...current, action.id]
                              : current.filter((id) => id !== action.id)
                          )}
                          type="checkbox"
                        />
                        <span>
                          <strong>{workflowLabel(action.type)}</strong>
                          <small>{action.reason}</small>
                          <code>{JSON.stringify(action.input)}</code>
                        </span>
                      </label>
                    ))}
                    <button className="primary-link" disabled={!approvalIds.length} onClick={approveActions} type="button">
                      Approve selected actions
                    </button>
                  </div>
                )}
                {selectedWorkflow.status === "awaiting_approval" && proposedActions.length === 0 && (
                  <p className="agent-empty">No actions were proposed. Nothing has been changed.</p>
                )}
                {activeStatuses.has(selectedWorkflow.status) && selectedWorkflow.status !== "executing" && (
                  <button className="btn-secondary agent-cancel" onClick={cancelWorkflow} type="button">
                    Cancel request
                  </button>
                )}
                {selectedWorkflow.error && <p className="form-error" role="alert">{selectedWorkflow.error}</p>}
                <div className="agent-event-log" aria-label="Workflow events">
                  <h3>Recent updates</h3>
                  {events.length ? events.map((event, index) => (
                    <p key={`${event.sequence}-${index}`}>
                      <span>{workflowLabel(event.type)}</span>
                      {event.data?.summary || event.data?.message || event.data?.error || ""}
                    </p>
                  )) : <p className="agent-help">Saved workflow updates will appear here.</p>}
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}

export default AgentWorkspace;
