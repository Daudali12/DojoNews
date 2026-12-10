import React, { useCallback, useEffect, useRef, useState } from "react";
import ArticleView from "../components/blog/ArticleView";
import { adminUrl, apiFetch } from "../api";
import { useAuth } from "../context/AuthContext";

const categoryOptions = [
  ["politics", "Politics"],
  ["ai", "AI"],
  ["cybersecurity", "Cybersecurity"],
  ["markets", "Markets"],
];

const emptyForm = {
  name: "",
  feedUrl: "",
  categories: ["politics", "ai", "cybersecurity", "markets"],
  permittedContentScope: "summary",
  pollingIntervalMinutes: 1440,
  maxItemsPerPoll: 100,
};

function convertClockTime(value, offsetMinutes) {
  const [hours, minutes] = value.split(":").map(Number);
  const totalMinutes = (hours * 60 + minutes + offsetMinutes + 1440) % 1440;
  const localHours = Math.floor(totalMinutes / 60);
  const localMinutes = totalMinutes % 60;
  return `${String(localHours).padStart(2, "0")}:${String(localMinutes).padStart(2, "0")}`;
}

function utcToPakistanTime(value) {
  return convertClockTime(value, 5 * 60);
}

function pakistanTimeToUtc(value) {
  return convertClockTime(value, -5 * 60);
}

function parseTags(value) {
  return String(value || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

async function readResponse(response) {
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || "The request could not be completed.");
  }
  return result;
}

const jobAlertPollIntervalMs = 30000;

function AdminSources() {
  const { csrfToken } = useAuth();
  const [activeTab, setActiveTab] = useState("overview");
  const [sources, setSources] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [jobsPage, setJobsPage] = useState(1);
  const [jobsPages, setJobsPages] = useState(1);
  const [jobStatusFilter, setJobStatusFilter] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editingSource, setEditingSource] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [automation, setAutomation] = useState({ enabled: false, dailyRunTimeUtc: "09:00" });
  const [scheduleSaveStatus, setScheduleSaveStatus] = useState("idle"); // idle | saving | saved | error
  const [runPipelineStatus, setRunPipelineStatus] = useState("idle"); // idle | running | success | error
  const [adminPosts, setAdminPosts] = useState([]);
  const [adminPostTotal, setAdminPostTotal] = useState(0);
  const [adminPostPages, setAdminPostPages] = useState(1);
  const [auditEvents, setAuditEvents] = useState([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPages, setAuditPages] = useState(1);
  const [postStatusFilter, setPostStatusFilter] = useState("");
  const [postOriginFilter, setPostOriginFilter] = useState("");
  const [postSearch, setPostSearch] = useState("");
  const [postSearchQuery, setPostSearchQuery] = useState("");
  const [postPage, setPostPage] = useState(1);
  const [selectedPost, setSelectedPost] = useState(null);
  const [selectedPostMode, setSelectedPostMode] = useState("preview");
  const [selectedTagsInput, setSelectedTagsInput] = useState("");
  const [isPostSaving, setIsPostSaving] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [geminiKeysHealth, setGeminiKeysHealth] = useState(null);
  const [jobAlert, setJobAlert] = useState([]);
  const knownJobAlertStatuses = useRef(null);
  const [agentWorkflow, setAgentWorkflow] = useState(null);
  const [agentRunning, setAgentRunning] = useState(false);
  const [agentEvents, setAgentEvents] = useState([]);

  const loadData = useCallback(async () => {
    const jobsParams = new URLSearchParams({ limit: "10", page: String(jobsPage) });
    if (jobStatusFilter) jobsParams.set("status", jobStatusFilter);

    const postsParams = new URLSearchParams({ limit: "10", page: String(postPage) });
    if (postStatusFilter) postsParams.set("status", postStatusFilter);
    if (postOriginFilter) postsParams.set("origin", postOriginFilter);
    if (postSearchQuery) postsParams.set("q", postSearchQuery);

    const [
      sourceResponse,
      jobResponse,
      automationResponse,
      postResponse,
      auditResponse,
      accountResponse,
      metricsResponse,
      geminiKeysHealthResponse,
    ] = await Promise.all([
      apiFetch(adminUrl("/sources")),
      apiFetch(adminUrl(`/jobs?${jobsParams.toString()}`)),
      apiFetch(adminUrl("/automation")),
      apiFetch(adminUrl(`/posts?${postsParams.toString()}`)),
      apiFetch(adminUrl(`/audit?limit=10&page=${auditPage}`)),
      apiFetch(adminUrl("/accounts")),
      apiFetch(adminUrl("/metrics")),
      apiFetch(adminUrl("/gemini-keys-health")),
    ]);
    const [
      sourceData,
      jobData,
      automationData,
      postData,
      auditData,
      accountData,
      metricsData,
      geminiKeysHealthData,
    ] = await Promise.all([
      readResponse(sourceResponse),
      readResponse(jobResponse),
      readResponse(automationResponse),
      readResponse(postResponse),
      readResponse(auditResponse),
      readResponse(accountResponse),
      readResponse(metricsResponse),
      readResponse(geminiKeysHealthResponse),
    ]);
    setSources(sourceData);
    setJobs(jobData.jobs);
    setJobsPages(Math.max(1, jobData.pages || 1));
    setAutomation(automationData);
    setAdminPosts(postData.posts);
    setAdminPostTotal(postData.total || 0);
    setAdminPostPages(Math.max(1, postData.pages || 1));
    setAuditEvents(auditData.events);
    setAuditPages(Math.max(1, auditData.pages || 1));
    setAccounts(accountData);
    setMetrics(metricsData);
    setGeminiKeysHealth(geminiKeysHealthData);
  }, [postStatusFilter, postOriginFilter, postSearchQuery, postPage, jobsPage, jobStatusFilter, auditPage]);

  useEffect(() => {
    const timer = setTimeout(() => setPostSearchQuery(postSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [postSearch]);

  useEffect(() => {
    let active = true;
    loadData()
      .catch((requestError) => {
        if (active) {
          setError(requestError.message);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  useEffect(() => {
    let active = true;
    let polling = false;
    const pollFailedJobs = async () => {
      if (polling) return;
      polling = true;
      try {
        const [failedResponse, quotaBlockedResponse] = await Promise.all([
          apiFetch(adminUrl("/jobs?status=failed&limit=50&page=1")),
          apiFetch(adminUrl("/jobs?status=quota-blocked&limit=50&page=1")),
        ]);
        const [failedData, quotaBlockedData] = await Promise.all([
          readResponse(failedResponse),
          readResponse(quotaBlockedResponse),
        ]);
        if (!active) return;

        const attentionJobs = [
          ...(failedData.jobs || []),
          ...(quotaBlockedData.jobs || []),
        ];
        const currentStatuses = new Map(
          attentionJobs.map((job) => [job.id, job.status])
        );
        const previousStatuses = knownJobAlertStatuses.current;
        if (previousStatuses === null) {
          if (attentionJobs.length) setJobAlert(attentionJobs);
        } else {
          const newlyFailedJobs = attentionJobs.filter(
            (job) => previousStatuses.get(job.id) !== job.status
          );
          if (newlyFailedJobs.length) setJobAlert(newlyFailedJobs);
        }
        knownJobAlertStatuses.current = currentStatuses;
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        polling = false;
      }
    };

    pollFailedJobs();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") pollFailedJobs();
    }, jobAlertPollIntervalMs);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const refreshMetrics = async () => {
      try {
        const response = await apiFetch(adminUrl("/metrics"));
        const result = await readResponse(response);
        if (active) setMetrics(result);
      } catch (requestError) {
        if (active) setError(requestError.message);
      }
    };
    const timer = setInterval(refreshMetrics, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!confirmAction) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setConfirmAction(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmAction]);

  const request = async (path, options = {}) => {
    const response = await apiFetch(adminUrl(path), options);
    return readResponse(response);
  };

  const refreshAfterAction = async (message) => {
    await loadData();
    setNotice(message);
    setError("");
  };

  const createSource = async (event) => {
    event.preventDefault();
    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      await request("/sources", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify(form),
      });
      setForm(emptyForm);
      await refreshAfterAction("RSS source added.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  };

  const updateSource = async (source, updates, message) => {
    setError("");
    setNotice("");
    try {
      await request(`/sources/${encodeURIComponent(source.id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify(updates),
      });
      await refreshAfterAction(message);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const saveEditedSource = async (event) => {
    event.preventDefault();
    if (!editingSource) return;
    setIsSaving(true);
    setError("");
    setNotice("");
    const payload = editingSource.systemKey
      ? {
          categories: editingSource.categories,
          permittedContentScope: editingSource.permittedContentScope,
          pollingIntervalMinutes: editingSource.pollingIntervalMinutes,
          maxItemsPerPoll: editingSource.maxItemsPerPoll,
        }
      : {
          name: editingSource.name,
          feedUrl: editingSource.feedUrl,
          categories: editingSource.categories,
          permittedContentScope: editingSource.permittedContentScope,
          pollingIntervalMinutes: editingSource.pollingIntervalMinutes,
          maxItemsPerPoll: editingSource.maxItemsPerPoll,
        };
    try {
      await request(`/sources/${encodeURIComponent(editingSource.id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify(payload),
      });
      setEditingSource(null);
      await refreshAfterAction("Source settings updated.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSaving(false);
    }
  };

  const runSource = async (source) => {
    setError("");
    setNotice("");
    try {
      await request(`/sources/${encodeURIComponent(source.id)}/run`, {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken },
      });
      await refreshAfterAction(`A run for ${source.name} was queued.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const retryJob = async (job) => {
    setError("");
    setNotice("");
    try {
      await request(`/jobs/${encodeURIComponent(job.id)}/retry`, {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken },
      });
      await refreshAfterAction("The job was queued for manual retry.");
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const retryAllJobs = async () => {
    setError("");
    setNotice("");
    try {
      const result = await request("/jobs/retry-all", {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken },
      });
      setJobAlert([]);
      await refreshAfterAction(
        `${result.modifiedCount} job(s) queued for retry.`
      );
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const updateAutomation = async (updates, message) => {
    setError("");
    setNotice("");
    try {
      await request("/automation", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify(updates),
      });
      await refreshAfterAction(message);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const saveSchedule = async () => {
    setError("");
    setNotice("");
    setScheduleSaveStatus("saving");
    try {
      await request("/automation", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({ dailyRunTimeUtc: automation.dailyRunTimeUtc }),
      });
      setScheduleSaveStatus("saved");
      setTimeout(() => setScheduleSaveStatus("idle"), 3000);
      await refreshAfterAction("Schedule saved. Next run time updated.");
    } catch (requestError) {
      setScheduleSaveStatus("error");
      setError(requestError.message);
      setTimeout(() => setScheduleSaveStatus("idle"), 3000);
    }
  };

  const runPipelineNow = async () => {
    setError("");
    setNotice("");
    setRunPipelineStatus("running");
    try {
      const result = await request("/automation/run-now", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
      });
      setRunPipelineStatus("success");
      setTimeout(() => setRunPipelineStatus("idle"), 3000);
      await refreshAfterAction(
        `Pipeline triggered: ${result.sourceJobsEnqueued} source job(s), ${result.candidateJobsEnqueued} candidate job(s) enqueued.`
      );
    } catch (requestError) {
      setRunPipelineStatus("error");
      setError(requestError.message);
      setTimeout(() => setRunPipelineStatus("idle"), 3000);
    }
  };

  const subscribeToWorkflowEvents = (workflowId) => {
    const eventSource = new EventSource(
      adminUrl(`/api/agent/workflows/${encodeURIComponent(workflowId)}/events`, true),
      { withCredentials: true }
    );

    const handleEvent = (event) => {
      try {
        const data = JSON.parse(event.data);
        setAgentEvents((current) => {
          const next = [...current, data].filter(
            (entry, index, self) =>
              self.findIndex((candidate) => candidate.sequence === entry.sequence) === index
          );
          return next.slice(-50);
        });

        if (data?.data?.status && ["completed", "failed", "cancelled"].includes(data.data.status)) {
          eventSource.close();
          setAgentRunning(false);
        }
        if (["workflow.completed", "workflow.failed", "workflow.cancelled"].includes(data?.type)) {
          eventSource.close();
          setAgentRunning(false);
        }
      } catch (_error) {
        // Ignore malformed SSE payloads.
      }
    };

    eventSource.addEventListener("workflow.event", handleEvent);
    // Fallback for servers that emit unnamed SSE messages.
    eventSource.onmessage = handleEvent;

    eventSource.onerror = () => {
      // EventSource will auto-retry on transient errors; only mark stopped when closed.
      if (eventSource.readyState === EventSource.CLOSED) {
        setAgentRunning(false);
      }
    };

    return () => {
      eventSource.close();
    };
  };

  const runAgentWorkflow = async () => {
    if (
      !window.confirm(
        "This will create and execute an agent workflow. The admin will need to approve specific actions before execution. Continue?"
      )
    ) {
      return;
    }

    setAgentRunning(true);
    setAgentWorkflow(null);
    setAgentEvents([]);
    setError("");

    try {
      const response = await apiFetch(adminUrl("/api/agent/workflows", true), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({
          prompt:
            "Run automated editorial analysis and generate publishing recommendations for recent stories.",
        }),
      });
      const result = await readResponse(response);

      setAgentWorkflow(result.workflow);
      subscribeToWorkflowEvents(result.workflow.id);
    } catch (requestError) {
      setAgentRunning(false);
      setError(requestError.message);
      setTimeout(() => setError(""), 5000);
    }
  };

  const executePostAction = async (post, action) => {
    setError("");
    setNotice("");
    try {
      const outcome = await request(`/posts/${encodeURIComponent(post.id)}/${action}`, {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken },
      });
      if (selectedPost?.id === post.id) {
        setSelectedPost((current) => (current ? { ...current, status: outcome.status } : null));
      }
      const actionLabels = {
        publish: `ΓÇ£${post.title || "Post"}ΓÇ¥ is now published and live.`,
        unpublish: `ΓÇ£${post.title || "Post"}ΓÇ¥ was unpublished and moved to draft.`,
        archive: `ΓÇ£${post.title || "Post"}ΓÇ¥ was archived and removed from public routes.`,
        restore: `ΓÇ£${post.title || "Post"}ΓÇ¥ was restored to draft.`,
      };
      await refreshAfterAction(actionLabels[action] || `Post ${action}ed.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setConfirmAction(null);
    }
  };

  const requestPostStatusChange = (post, action) => {
    if (["unpublish", "archive"].includes(action)) {
      setConfirmAction({ post, action });
      return;
    }
    executePostAction(post, action);
  };

  const inspectPost = async (post, mode = "preview") => {
    setError("");
    try {
      const detail = await request(`/posts/${encodeURIComponent(post.id)}`);
      setSelectedPost(detail);
      setSelectedTagsInput((detail.tags || []).join(", "));
      setSelectedPostMode(mode);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const updateSelectedPost = (field, value) => {
    setSelectedPost((current) => ({ ...current, [field]: value }));
  };

  const saveSelectedPost = async (event) => {
    event.preventDefault();
    setIsPostSaving(true);
    setError("");
    try {
      const parsedTags = parseTags(selectedTagsInput);
      await request(`/posts/${encodeURIComponent(selectedPost.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({
          title: selectedPost.title,
          excerpt: selectedPost.excerpt,
          body: selectedPost.body,
          category: selectedPost.category,
          cover: selectedPost.cover,
          tags: parsedTags,
        }),
      });
      setSelectedPost((current) => (current ? { ...current, tags: parsedTags } : null));
      await refreshAfterAction("Post changes saved to a new revision.");
      setSelectedPostMode("preview");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsPostSaving(false);
    }
  };

  const updateAccount = async (account, updates, message) => {
    setError("");
    setNotice("");
    try {
      await request(`/accounts/${encodeURIComponent(account.id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify(updates),
      });
      await refreshAfterAction(message);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const setField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const toggleCategory = (category) => {
    setForm((current) => ({
      ...current,
      categories: current.categories.includes(category)
        ? current.categories.filter((item) => item !== category)
        : [...current.categories, category],
    }));
  };

  const toggleEditSourceCategory = (category) => {
    setEditingSource((current) => ({
      ...current,
      categories: current.categories.includes(category)
        ? current.categories.filter((item) => item !== category)
        : [...current.categories, category],
    }));
  };

  const attentionJobCount =
    (metrics?.failedJobs || 0) + (metrics?.quotaBlockedJobs || 0);
  const attentionJobLabel = `${attentionJobCount} job${attentionJobCount === 1 ? "" : "s"} ${
    attentionJobCount === 1 ? "needs" : "need"
  } attention`;

  const tabs = [
    { id: "overview", label: "Overview & Automation" },
    { id: "posts", label: `Posts (${adminPostTotal})` },
    { id: "sources", label: `Sources (${sources.length})` },
    {
      id: "jobs",
      label: attentionJobCount ? `Jobs (${attentionJobCount} attention)` : "Jobs",
    },
    { id: "accounts", label: `Accounts (${accounts.length})` },
    { id: "audit", label: "Audit Log" },
  ];

  return (
    <main className="writer-dashboard admin-sources">
      <header className="writer-dashboard-header">
        <div>
          <p className="eyebrow">ADMIN WORKSPACE</p>
          <h1>Editorial &amp; Automation Console</h1>
          <p>Manage automatic publishing, review posts, configure sources, and monitor pipeline runs.</p>
        </div>
        <div className="admin-header-pill">
          <button
            aria-label={`Job notifications: ${attentionJobCount ? attentionJobLabel : "no jobs need attention"}`}
            className="admin-notification-button"
            onClick={() => {
              setActiveTab("jobs");
              setJobStatusFilter("");
              setJobsPage(1);
            }}
            title="Job notifications"
            type="button"
          >
            <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
              <path d="M10 21h4" />
            </svg>
            {attentionJobCount > 0 && (
              <span aria-hidden="true" className="admin-notification-count">
                {attentionJobCount}
              </span>
            )}
          </button>
          <span className={`post-status post-status-${automation.enabled ? "published" : "draft"}`}>
            Automation {automation.enabled ? "active" : "paused"}
          </span>
        </div>
      </header>

      <nav className="admin-tabs" aria-label="Admin sections">
        {tabs.map((tab) => (
          <button
            aria-current={activeTab === tab.id ? "page" : undefined}
            className={`admin-tab-btn${activeTab === tab.id ? " is-active" : ""}`}
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {jobAlert.length > 0 && (
        <div className="admin-job-alert" role="alert">
          <p>
            <strong>Automation needs attention.</strong>{" "}
            {jobAlert.length} job{jobAlert.length === 1 ? "" : "s"} failed or were
            blocked by quota:{" "}
            {jobAlert
              .slice(0, 3)
              .map((job) => job.targetName || job.type)
              .join(", ")}
            {jobAlert.length > 3 ? ` and ${jobAlert.length - 3} more.` : "."}
          </p>
          <div className="admin-job-alert-actions">
            <button
              onClick={() => {
                setActiveTab("jobs");
                setJobStatusFilter("");
                setJobsPage(1);
              }}
              type="button"
            >
              View jobs
            </button>
            <button
              onClick={retryAllJobs}
              type="button"
            >
              Reset all stuck jobs
            </button>
            <button
              aria-label="Dismiss job alert"
              onClick={() => setJobAlert([])}
              type="button"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {activeTab === "overview" && (
        <>
          <section aria-labelledby="automation-title" className="admin-panel">
            <h2 id="automation-title">Automatic publishing</h2>
            <p className="panel-subtitle">
              When enabled, the worker starts its daily source check at the selected Pakistan time. It only publishes fresh AI stories that pass validation.
            </p>
            <div className="automation-controls">
              <label className="admin-category-option admin-toggle-row">
                <input
                  checked={automation.enabled}
                  onChange={(event) =>
                    updateAutomation(
                      { enabled: event.target.checked },
                      `Automatic publishing ${event.target.checked ? "enabled" : "paused"}.`
                    )
                  }
                  type="checkbox"
                />
                Enable automated drafts and publishing
              </label>
              <div className="automation-time-field">
                <label htmlFor="automation-time">Daily run time (Pakistan time)</label>
                <input
                  id="automation-time"
                  onChange={(event) => {
                    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(event.target.value)) {
                      setAutomation((current) => ({
                        ...current,
                        dailyRunTimeUtc: pakistanTimeToUtc(event.target.value),
                      }));
                    }
                  }}
                  step="60"
                  type="time"
                  value={utcToPakistanTime(automation.dailyRunTimeUtc)}
                  disabled={scheduleSaveStatus === "saving"}
                />
                <button
                  onClick={saveSchedule}
                  disabled={scheduleSaveStatus === "saving"}
                  className="btn-secondary"
                >
                  {scheduleSaveStatus === "saving"
                    ? "SavingΓÇª"
                    : scheduleSaveStatus === "saved"
                      ? "Saved"
                      : "Save schedule"}
                </button>
                <small>Converted from Pakistan time (UTC+5) and stored internally as UTC.</small>
              </div>
              {automation.nextRunUtc || automation.nextRunPkt ? (
                <div className="automation-next-run">
                  <strong>Next scheduled run:</strong>{" "}
                  {automation.nextRunPkt
                    ? new Date(automation.nextRunPkt).toLocaleString(undefined, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      }) + " PKT"
                    : "ΓÇö"}
                  {" ┬╖ "}
                  {automation.nextRunUtc
                    ? new Date(automation.nextRunUtc).toLocaleString(undefined, {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      }) + " UTC"
                    : "ΓÇö"}
                </div>
              ) : null}
              <div className="automation-run-now">
                <button
                  onClick={runPipelineNow}
                  disabled={
                    !automation.enabled || runPipelineStatus === "running"
                  }
                  className={runPipelineStatus === "running" ? "btn-secondary" : "btn-outline"}
                >
                  {runPipelineStatus === "running"
                    ? "RunningΓÇª"
                    : runPipelineStatus === "success"
                      ? "Triggered"
                      : "Run now (test pipeline)"}
                </button>
                <button
                  onClick={runAgentWorkflow}
                  disabled={agentRunning || !automation.enabled}
                  className={agentRunning ? "btn-secondary" : "btn-outline"}
                >
                  {agentRunning
                    ? "RunningΓÇª"
                    : "Run agent workflow"}
                </button>
                {!automation.enabled && (
                  <small>Enable automatic publishing first to run the pipeline.</small>
                )}
              </div>
            </div>
          </section>

          {geminiKeysHealth && geminiKeysHealth.totalKeys > 0 && (
            <section aria-labelledby="gemini-keys-title" className="admin-panel">
              <h2 id="gemini-keys-title">Gemini API Keys Health</h2>
              <p className="panel-subtitle">
                Status of configured Gemini API keys. Keys on cooldown (60s after 429/quota errors) are temporarily skipped.
              </p>
              <div className="gemini-keys-health-grid">
                <div>
                  <strong>Total Keys:</strong> {geminiKeysHealth.totalKeys} &nbsp; | &nbsp;
                  <strong>Healthy:</strong> {geminiKeysHealth.healthyKeys}
                </div>
                <div className="gemini-keys-list" style={{ marginTop: "0.5rem" }}>
                  {geminiKeysHealth.keys.map((key) => (
                    <span
                      key={key.index}
                      className={`gemini-key-badge ${key.isHealthy ? "healthy" : "cooldown"}`}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        margin: "0.25rem",
                        padding: "0.25rem 0.5rem",
                        borderRadius: "4px",
                        fontSize: "0.85rem",
                        background: key.isHealthy ? "#d4edda" : "#f8d7da",
                        color: key.isHealthy ? "#155724" : "#721c24",
                        border: key.isHealthy ? "1px solid #c3e6cb" : "1px solid #f5c6cb",
                      }}
                    >
                      Key #{key.index} ({key.masked})
                      {key.isHealthy ? " ✅" : ` ⏳ Cooldown ${Math.ceil(key.cooldownRemainingMs / 1000)}s`}
                    </span>
                  ))}
                </div>
              </div>
            </section>
          )}

          <section aria-labelledby="metrics-title" className="admin-panel">
            <h2 id="metrics-title">Pipeline ┬╖ last 24 hours</h2>
            {metrics ? (
              <dl className="admin-metrics-grid">
                <div><dt>Fresh source items</dt><dd>{metrics.freshItems}</dd></div>
                <div><dt>Candidate stories</dt><dd>{metrics.candidateStories}</dd></div>
                <div><dt>Ambiguous matches</dt><dd>{metrics.ambiguousStories}</dd></div>
                <div><dt>AI posts published</dt><dd>{metrics.publishedAutomated}</dd></div>
                <div><dt>Failed jobs</dt><dd>{metrics.failedJobs}</dd></div>
                <div><dt>Quota blocked</dt><dd>{metrics.quotaBlockedJobs}</dd></div>
                <div><dt>Provider throttles (24h)</dt><dd>{metrics.providerThrottles}</dd></div>
                <div><dt>Validation failures</dt><dd>{metrics.validationFailures}</dd></div>
                <div><dt>Jobs created</dt><dd>{metrics.totalJobs}</dd></div>
                <div><dt>Stalled jobs</dt><dd>{metrics.stalledJobs}</dd></div>
                <div><dt>Sources with 3+ consecutive failures</dt><dd>{metrics.repeatedSourceFailures}</dd></div>
                <div>
                  <dt>Worker heartbeat</dt>
                  <dd className="metric-text">
                    {metrics.workerHeartbeatStale
                      ? "No heartbeat in the last minute"
                      : `Seen ${new Date(metrics.workerHeartbeatAt).toLocaleTimeString()}`}
                  </dd>
                </div>
              </dl>
            ) : (
              <p role="status">Loading pipeline metrics...</p>
            )}
          </section>
        </>
      )}

      {activeTab === "posts" && (
        <section aria-labelledby="admin-posts-title" className="admin-panel">
          <h2 id="admin-posts-title">All posts</h2>
          <div className="admin-post-filters">
            <div className="admin-filter-group">
              <label htmlFor="admin-post-search">Search by title</label>
              <input
                id="admin-post-search"
                onChange={(event) => { setPostSearch(event.target.value); setPostPage(1); }}
                placeholder="Search posts"
                type="search"
                value={postSearch}
              />
            </div>
            <div className="admin-filter-group">
              <label htmlFor="admin-post-status">Status</label>
              <select
                id="admin-post-status"
                onChange={(event) => { setPostStatusFilter(event.target.value); setPostPage(1); }}
                value={postStatusFilter}
              >
                <option value="">All statuses</option>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>
            </div>
            <div className="admin-filter-group">
              <label htmlFor="admin-post-origin">Origin</label>
              <select
                id="admin-post-origin"
                onChange={(event) => { setPostOriginFilter(event.target.value); setPostPage(1); }}
                value={postOriginFilter}
              >
                <option value="">All origins</option>
                <option value="automated">AI-generated</option>
                <option value="writer">Writer</option>
              </select>
            </div>
          </div>

          {!isLoading && adminPosts.length === 0 && <p>No posts match the current filters.</p>}
          <div className="admin-source-list">
            {adminPosts.map((post) => (
              <article className="admin-source-card" key={post.id}>
                <div>
                  <span className={`post-status post-status-${post.status}`}>{post.status}</span>
                  {post.origin === "automated" && <span className="admin-system-label">AI-generated</span>}
                  <h3>{post.title || "Untitled post"}</h3>
                  <p>
                    {post.category} ┬╖ {post.author} ┬╖ updated{" "}
                    {post.updatedAt ? new Date(post.updatedAt).toLocaleDateString() : "date unavailable"}
                  </p>
                  {post.modelMetadata && (
                    <dl className="admin-model-metadata">
                      <div><dt>Provider</dt><dd>{post.modelMetadata.provider || "Unknown"}</dd></div>
                      <div><dt>Model</dt><dd>{post.modelMetadata.model || "Unknown"}</dd></div>
                      <div><dt>Prompt</dt><dd>{post.modelMetadata.promptVersion || "Unknown"}</dd></div>
                      {post.modelMetadata.usage?.totalTokenCount != null && (
                        <div><dt>Tokens</dt><dd>{post.modelMetadata.usage.totalTokenCount}</dd></div>
                      )}
                      {(post.modelMetadata.generatedAt || post.modelMetadata.validatedAt) && (
                        <div><dt>Generated</dt><dd>{new Date(post.modelMetadata.generatedAt || post.modelMetadata.validatedAt).toLocaleString()}</dd></div>
                      )}
                    </dl>
                  )}
                  {post.validationResult && (
                    <p role="status"><strong>Validation:</strong> {post.validationResult}</p>
                  )}
                </div>
                <div className="admin-source-actions">
                  <button onClick={() => inspectPost(post, "preview")} type="button">Preview</button>
                  <button onClick={() => inspectPost(post, "edit")} type="button">Edit</button>
                  {post.status === "draft" && (
                    <button onClick={() => requestPostStatusChange(post, "publish")} type="button">Publish</button>
                  )}
                  {post.status === "published" && (
                    <button className="btn-warning" onClick={() => requestPostStatusChange(post, "unpublish")} type="button">Unpublish</button>
                  )}
                  {post.status !== "archived" && (
                    <button className="btn-danger-outline" onClick={() => requestPostStatusChange(post, "archive")} type="button">Archive</button>
                  )}
                  {post.status === "archived" && (
                    <button onClick={() => requestPostStatusChange(post, "restore")} type="button">Restore as draft</button>
                  )}
                </div>
              </article>
            ))}
          </div>

          <nav className="pagination" aria-label="Admin post pages">
            <button disabled={postPage <= 1} onClick={() => setPostPage((page) => page - 1)} type="button">Previous</button>
            <span>Page {postPage} of {adminPostPages}</span>
            <button disabled={postPage >= adminPostPages} onClick={() => setPostPage((page) => page + 1)} type="button">Next</button>
          </nav>

          {selectedPost && (
            <section className="admin-post-detail" aria-labelledby="admin-post-detail-title">
              <div className="admin-post-detail-heading">
                <div>
                  <span className={`post-status post-status-${selectedPost.status}`}>{selectedPost.status}</span>
                  <h3 id="admin-post-detail-title">
                    {selectedPostMode === "edit"
                      ? (selectedPost.status === "published" ? "Edit published post" : "Edit post")
                      : "Post preview & sources"}
                  </h3>
                </div>
                <div className="admin-source-actions">
                  <button
                    onClick={() => setSelectedPostMode(selectedPostMode === "edit" ? "preview" : "edit")}
                    type="button"
                  >
                    {selectedPostMode === "edit" ? "Switch to preview" : "Switch to edit"}
                  </button>
                  {selectedPost.status === "draft" && (
                    <button onClick={() => requestPostStatusChange(selectedPost, "publish")} type="button">Publish</button>
                  )}
                  {selectedPost.status === "published" && (
                    <button className="btn-warning" onClick={() => requestPostStatusChange(selectedPost, "unpublish")} type="button">Unpublish</button>
                  )}
                  {selectedPost.status !== "archived" && (
                    <button className="btn-danger-outline" onClick={() => requestPostStatusChange(selectedPost, "archive")} type="button">Archive</button>
                  )}
                  {selectedPost.status === "archived" && (
                    <button onClick={() => requestPostStatusChange(selectedPost, "restore")} type="button">Restore as draft</button>
                  )}
                  <button className="btn-secondary" onClick={() => setSelectedPost(null)} type="button">Close</button>
                </div>
              </div>

              {selectedPost.validationResult && (
                <p className="status-banner" role="status">
                  <strong>Validation result:</strong> {selectedPost.validationResult}
                </p>
              )}

              {selectedPostMode === "preview" ? (
                <div className="post-preview blog-details">
                  <ArticleView
                    article={{
                      ...selectedPost,
                      tags: parseTags(selectedTagsInput),
                      aiGenerated: selectedPost.origin === "automated",
                    }}
                    isPreview
                  />
                </div>
              ) : (
                <form className="post-editor-form" onSubmit={saveSelectedPost}>
                  <label htmlFor="admin-edit-title">Title</label>
                  <input
                    id="admin-edit-title"
                    maxLength="180"
                    onChange={(event) => updateSelectedPost("title", event.target.value)}
                    value={selectedPost.title}
                  />
                  <label htmlFor="admin-edit-excerpt">Excerpt</label>
                  <textarea
                    id="admin-edit-excerpt"
                    maxLength="400"
                    onChange={(event) => updateSelectedPost("excerpt", event.target.value)}
                    rows="3"
                    value={selectedPost.excerpt}
                  />
                  <label htmlFor="admin-edit-category">Category</label>
                  <select
                    id="admin-edit-category"
                    onChange={(event) => updateSelectedPost("category", event.target.value)}
                    value={selectedPost.category}
                  >
                    {categoryOptions.map(([val, label]) => (
                      <option key={val} value={val}>{label}</option>
                    ))}
                    {!categoryOptions.some(([val]) => val === selectedPost.category) && (
                      <option value={selectedPost.category}>{selectedPost.category}</option>
                    )}
                  </select>
                  <label htmlFor="admin-edit-tags">Tags (comma separated)</label>
                  <input
                    id="admin-edit-tags"
                    onChange={(event) => {
                      setSelectedTagsInput(event.target.value);
                      updateSelectedPost("tags", parseTags(event.target.value));
                    }}
                    value={selectedTagsInput}
                  />
                  <label htmlFor="admin-edit-cover">Cover URL (HTTPS)</label>
                  <input
                    id="admin-edit-cover"
                    onChange={(event) => updateSelectedPost("cover", event.target.value)}
                    value={selectedPost.cover}
                  />
                  <label htmlFor="admin-edit-body">Body (Markdown)</label>
                  <textarea
                    id="admin-edit-body"
                    onChange={(event) => updateSelectedPost("body", event.target.value)}
                    rows="12"
                    value={selectedPost.body}
                  />
                  {selectedPost.sources?.length > 0 && (
                    <aside className="source-links">
                      <h4>Supporting sources</h4>
                      <ul>
                        {selectedPost.sources.map((source) => (
                          <li key={source.id}>
                            <a href={source.url} rel="noopener noreferrer" target="_blank">
                              {source.publisher}: {source.headline}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </aside>
                  )}
                  <button disabled={isPostSaving} type="submit">
                    {isPostSaving ? "SavingΓÇª" : "Save revision"}
                  </button>
                </form>
              )}
            </section>
          )}
        </section>
      )}

      {activeTab === "sources" && (
        <>
          <section aria-labelledby="add-source-title" className="admin-panel">
            <h2 id="add-source-title">Add an RSS source</h2>
            <form className="admin-source-form" onSubmit={createSource}>
              <label htmlFor="source-name">Source name</label>
              <input
                id="source-name"
                maxLength="120"
                onChange={(event) => setField("name", event.target.value)}
                required
                value={form.name}
              />
              <label htmlFor="source-feed-url">Feed URL</label>
              <input
                id="source-feed-url"
                onChange={(event) => setField("feedUrl", event.target.value)}
                required
                type="url"
                value={form.feedUrl}
              />
              <fieldset>
                <legend>Categories</legend>
                {categoryOptions.map(([value, label]) => (
                  <label className="admin-category-option" key={value}>
                    <input
                      checked={form.categories.includes(value)}
                      onChange={() => toggleCategory(value)}
                      type="checkbox"
                    />
                    {label}
                  </label>
                ))}
              </fieldset>
              <label htmlFor="source-scope">Permitted content</label>
              <select
                id="source-scope"
                onChange={(event) => setField("permittedContentScope", event.target.value)}
                value={form.permittedContentScope}
              >
                <option value="headline">Headline only</option>
                <option value="summary">Headline and summary</option>
                <option value="full-text">Full text when permitted</option>
              </select>
              <label htmlFor="source-interval">Polling interval (minutes)</label>
              <input
                id="source-interval"
                max="10080"
                min="60"
                onChange={(event) =>
                  setField("pollingIntervalMinutes", Number(event.target.value))
                }
                required
                type="number"
                value={form.pollingIntervalMinutes}
              />
              <label htmlFor="source-limit">Maximum items per category / feed poll</label>
              <input
                id="source-limit"
                max="250"
                min="1"
                onChange={(event) => setField("maxItemsPerPoll", Number(event.target.value))}
                required
                type="number"
                value={form.maxItemsPerPoll}
              />
              <button disabled={isSaving || form.categories.length === 0} type="submit">
                {isSaving ? "Adding source..." : "Add source"}
              </button>
            </form>
          </section>

          <section aria-labelledby="configured-sources-title" className="admin-panel">
            <h2 id="configured-sources-title">Configured sources</h2>
            {isLoading && <p role="status">Loading sources...</p>}
            {!isLoading && sources.length === 0 && (
              <p>No sources are configured yet. The built-in GDELT source appears when the worker starts.</p>
            )}
            <div className="admin-source-list">
              {sources.map((source) => (
                <article className="admin-source-card" key={source.id}>
                  <div>
                    <span className={`post-status post-status-${source.enabled ? "published" : "draft"}`}>
                      {source.enabled ? "enabled" : "disabled"}
                    </span>
                    {source.systemKey && <span className="admin-system-label">Built-in</span>}
                    <h3>{source.name}</h3>
                    <p>{source.type === "gdelt" ? "GDELT DOC API" : source.feedUrl}</p>
                    <p>
                      {source.categories.join(", ")} ┬╖ every {source.pollingIntervalMinutes} min ┬╖ scope: {source.permittedContentScope}
                    </p>
                    <p>Maximum {source.maxItemsPerPoll} items {source.type === "gdelt" ? "per category" : "per feed poll"}</p>
                    <p>
                      Last run: {source.lastFetchAt
                        ? `${new Date(source.lastFetchAt).toLocaleString()} (${source.lastFetchStatus})`
                        : "Not run yet"}
                    </p>
                    {source.lastFetchError && (
                      <p className="form-error">{source.lastFetchError}</p>
                    )}
                    {source.consecutiveFetchFailures >= 3 && (
                      <p className="form-error" role="alert">
                        This source has failed or partially failed {source.consecutiveFetchFailures} fetches in a row.
                      </p>
                    )}
                  </div>
                  <div className="admin-source-actions">
                    <button onClick={() => setEditingSource({ ...source })} type="button">
                      Edit
                    </button>
                    <button
                      onClick={() =>
                        updateSource(
                          source,
                          { enabled: !source.enabled },
                          `${source.name} ${source.enabled ? "disabled" : "enabled"}.`
                        )
                      }
                      type="button"
                    >
                      {source.enabled ? "Disable" : "Enable"}
                    </button>
                    <button
                      disabled={!source.enabled}
                      onClick={() => runSource(source)}
                      type="button"
                    >
                      Run now
                    </button>
                  </div>
                </article>
              ))}
            </div>

            {editingSource && (
              <section className="admin-post-detail" aria-labelledby="edit-source-title">
                <div className="admin-post-detail-heading">
                  <h3 id="edit-source-title">Edit source: {editingSource.name}</h3>
                  <button className="btn-secondary" onClick={() => setEditingSource(null)} type="button">Cancel</button>
                </div>
                <form className="admin-source-form" onSubmit={saveEditedSource}>
                  {!editingSource.systemKey && (
                    <>
                      <label htmlFor="edit-source-name">Source name</label>
                      <input
                        id="edit-source-name"
                        maxLength="120"
                        onChange={(event) => setEditingSource((c) => ({ ...c, name: event.target.value }))}
                        required
                        value={editingSource.name}
                      />
                      <label htmlFor="edit-source-url">Feed URL</label>
                      <input
                        id="edit-source-url"
                        onChange={(event) => setEditingSource((c) => ({ ...c, feedUrl: event.target.value }))}
                        required
                        type="url"
                        value={editingSource.feedUrl}
                      />
                    </>
                  )}
                  <fieldset>
                    <legend>Categories</legend>
                    {categoryOptions.map(([value, label]) => (
                      <label className="admin-category-option" key={value}>
                        <input
                          checked={editingSource.categories.includes(value)}
                          onChange={() => toggleEditSourceCategory(value)}
                          type="checkbox"
                        />
                        {label}
                      </label>
                    ))}
                  </fieldset>
                  <label htmlFor="edit-source-scope">Permitted content</label>
                  <select
                    id="edit-source-scope"
                    onChange={(event) => setEditingSource((c) => ({ ...c, permittedContentScope: event.target.value }))}
                    value={editingSource.permittedContentScope}
                  >
                    <option value="headline">Headline only</option>
                    <option value="summary">Headline and summary</option>
                    <option value="full-text">Full text when permitted</option>
                  </select>
                  <label htmlFor="edit-source-interval">Polling interval (minutes)</label>
                  <input
                    id="edit-source-interval"
                    max="10080"
                    min="60"
                    onChange={(event) => setEditingSource((c) => ({ ...c, pollingIntervalMinutes: Number(event.target.value) }))}
                    required
                    type="number"
                    value={editingSource.pollingIntervalMinutes}
                  />
                  <label htmlFor="edit-source-limit">Maximum items per poll</label>
                  <input
                    id="edit-source-limit"
                    max="250"
                    min="1"
                    onChange={(event) => setEditingSource((c) => ({ ...c, maxItemsPerPoll: Number(event.target.value) }))}
                    required
                    type="number"
                    value={editingSource.maxItemsPerPoll}
                  />
                  <button disabled={isSaving || editingSource.categories.length === 0} type="submit">
                    {isSaving ? "SavingΓÇª" : "Save source changes"}
                  </button>
                </form>
              </section>
            )}
          </section>
        </>
      )}

      {activeTab === "jobs" && (
        <section aria-labelledby="ingestion-jobs-title" className="admin-panel">
          <div className="admin-panel-header">
            <h2 id="ingestion-jobs-title">Recent automation and ingestion jobs</h2>
            <div className="admin-post-filters">
              <label htmlFor="admin-job-status">Status</label>
              <select
                id="admin-job-status"
                onChange={(event) => { setJobStatusFilter(event.target.value); setJobsPage(1); }}
                value={jobStatusFilter}
              >
                <option value="">All statuses</option>
                <option value="queued">Queued</option>
                <option value="running">Running</option>
                <option value="succeeded">Succeeded</option>
                <option value="failed">Failed</option>
                <option value="quota-blocked">Quota blocked</option>
                <option value="expired">Expired</option>
              </select>
              <button
                onClick={retryAllJobs}
                disabled={attentionJobCount === 0}
                className="btn-secondary"
              >
                Reset all stuck jobs ({attentionJobCount})
              </button>
            </div>
          </div>
          {!isLoading && jobs.length === 0 && <p>No jobs match the selected filter.</p>}
          <div className="admin-job-list">
            {jobs.map((job) => (
              <article className="admin-job-card" key={job.id}>
                <div>
                  <div className="writer-card-badges">
                    <span className={`post-status post-status-${job.status}`}>{job.status}</span>
                    <span className="admin-system-label">Stage: {job.stage || job.type}</span>
                  </div>
                  <h3>{job.targetName || job.type}</h3>
                  <p>
                    {job.type} ┬╖ attempt {job.attemptCount}/{job.maxAttempts} this run ┬╖ {job.totalAttemptCount} total ┬╖ {job.manualRetryCount} manual retries
                  </p>
                  {job.type === "generate-post" && job.status === "failed" && job.lastError?.startsWith("Draft validation failed") && (
                    <p role="status">The generated draft remains private because automated validation failed.</p>
                  )}
                  {job.status === "quota-blocked" && (
                    <p role="status">Provider quota exhausted this run. Retry after quota is available.</p>
                  )}
                  <p>{new Date(job.runAt).toLocaleString()}</p>
                  {job.lastError && (
                    <p className="form-error" role="alert">
                      <strong>Last attempt reason:</strong> {job.lastError}
                    </p>
                  )}
                </div>
                {["failed", "quota-blocked"].includes(job.status) && (
                  <button onClick={() => retryJob(job)} type="button">
                    Retry
                  </button>
                )}
              </article>
            ))}
          </div>
          {jobsPages > 1 && (
            <nav className="pagination" aria-label="Automation job pages">
              <button disabled={jobsPage <= 1} onClick={() => setJobsPage((page) => Math.max(1, page - 1))} type="button">Previous</button>
              <span>Page {jobsPage} of {jobsPages}</span>
              <button disabled={jobsPage >= jobsPages} onClick={() => setJobsPage((page) => Math.min(jobsPages, page + 1))} type="button">Next</button>
            </nav>
          )}
        </section>
      )}

      {activeTab === "accounts" && (
        <section aria-labelledby="accounts-title" className="admin-panel">
          <h2 id="accounts-title">Accounts</h2>
          {!isLoading && accounts.length === 0 && <p>No accounts found.</p>}
          <div className="admin-source-list">
            {accounts.map((account) => (
              <article className="admin-source-card" key={account.id}>
                <div>
                  <span className={`post-status post-status-${account.active ? "published" : "draft"}`}>
                    {account.active ? "active" : "inactive"}
                  </span>
                  <h3>{account.email}</h3>
                  <p>Role: {account.role}</p>
                </div>
                <div className="admin-source-actions">
                  <button
                    onClick={() =>
                      updateAccount(
                        account,
                        { role: account.role === "admin" ? "writer" : "admin" },
                        `${account.email} role updated.`
                      )
                    }
                    type="button"
                  >
                    Make {account.role === "admin" ? "writer" : "admin"}
                  </button>
                  <button
                    onClick={() =>
                      updateAccount(
                        account,
                        { active: !account.active },
                        `${account.email} ${account.active ? "deactivated" : "activated"}.`
                      )
                    }
                    type="button"
                  >
                    {account.active ? "Deactivate" : "Activate"}
                  </button>
                </div>
              </article>
            ))}
          </div>
          {agentWorkflow && agentRunning && (
            <div className="admin-agent-workflow-status" style={{ marginTop: "1rem", padding: "1rem", background: "#f8f9fa", borderRadius: "8px", border: "1px solid #dee2e6" }}>
              <h3>Agent Workflow in Progress</h3>
              <p>Workflow ID: {agentWorkflow.id} | Phase: {agentWorkflow.plan ? "planning" : "executing"}</p>
              <div className="admin-agent-events" style={{ maxHeight: "150px", overflowY: "auto", fontSize: "0.85rem" }}>
                {agentEvents.map((event) => (
                  <div key={event.sequence} className="admin-event-item">
                    <span className="admin-event-type"><strong>{event.type}</strong></span>{" "}
                    <span className="admin-event-time">
                      ({new Date(event.createdAt).toLocaleTimeString()})
                    </span>{" "}
                    <span className="admin-event-data">{JSON.stringify(event.data).substring(0, 80)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {activeTab === "audit" && (
        <section aria-labelledby="audit-history-title" className="admin-panel">
          <h2 id="audit-history-title">Audit history</h2>
          {!isLoading && auditEvents.length === 0 && <p>No audit events yet.</p>}
          <div className="admin-job-list">
            {auditEvents.map((event) => (
              <article className="admin-job-card" key={event.id}>
                <div>
                  <strong>{event.action}</strong>
                  <p>{event.actor} ┬╖ {new Date(event.createdAt).toLocaleString()}</p>
                  {event.targetId && <p>{event.targetType}: {event.targetId}</p>}
                </div>
              </article>
            ))}
          </div>
          {auditPages > 1 && (
            <nav className="pagination" aria-label="Audit history pages">
              <button disabled={auditPage <= 1} onClick={() => setAuditPage((page) => Math.max(1, page - 1))} type="button">Previous</button>
              <span>Page {auditPage} of {auditPages}</span>
              <button disabled={auditPage >= auditPages} onClick={() => setAuditPage((page) => Math.min(auditPages, page + 1))} type="button">Next</button>
            </nav>
          )}
        </section>
      )}

      {confirmAction && (
        <div className="modal-backdrop" role="presentation" onClick={() => setConfirmAction(null)}>
          <div
            aria-labelledby="admin-confirm-title"
            aria-modal="true"
            className="confirm-dialog"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <h2 id="admin-confirm-title">
              {confirmAction.action === "archive" ? "Archive this post?" : "Unpublish this post?"}
            </h2>
            <p>
              {confirmAction.action === "archive"
                ? `Archiving ΓÇ£${confirmAction.post.title || "Untitled"}ΓÇ¥ removes it immediately from public listings, search, and the sitemap. Its history is preserved, and only an admin can restore it to draft.`
                : `Unpublishing ΓÇ£${confirmAction.post.title || "Untitled"}ΓÇ¥ removes it immediately from public listings, search, and the sitemap, and returns it to draft status.`}
            </p>
            <div className="confirm-dialog-actions">
              <button className="btn-secondary" onClick={() => setConfirmAction(null)} type="button">
                Cancel
              </button>
              <button
                className="btn-danger"
                onClick={() => executePostAction(confirmAction.post, confirmAction.action)}
                type="button"
              >
                {confirmAction.action === "archive" ? "Confirm archive" : "Confirm unpublish"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default AdminSources;
