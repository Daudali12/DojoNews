import React, { useCallback, useEffect, useState } from "react";
import { adminUrl, apiFetch } from "./api";
import { useAuth } from "./AuthContext";
import MarkdownBody from "./MarkdownBody";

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

async function readResponse(response) {
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || "The request could not be completed.");
  }
  return result;
}

function AdminSources() {
  const { csrfToken } = useAuth();
  const [sources, setSources] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [automation, setAutomation] = useState({ enabled: true, dailyRunTimeUtc: "09:00" });
  const [adminPosts, setAdminPosts] = useState([]);
  const [adminPostPages, setAdminPostPages] = useState(1);
  const [auditEvents, setAuditEvents] = useState([]);
  const [postStatusFilter, setPostStatusFilter] = useState("");
  const [postOriginFilter, setPostOriginFilter] = useState("");
  const [postSearch, setPostSearch] = useState("");
  const [postPage, setPostPage] = useState(1);
  const [selectedPost, setSelectedPost] = useState(null);
  const [isPostSaving, setIsPostSaving] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [metrics, setMetrics] = useState(null);

  const loadData = useCallback(async () => {
    const [sourceResponse, jobResponse, automationResponse, postResponse, auditResponse, accountResponse, metricsResponse] = await Promise.all([
      apiFetch(adminUrl("/sources")),
      apiFetch(adminUrl("/jobs?limit=10")),
      apiFetch(adminUrl("/automation")),
      apiFetch(adminUrl(`/posts?limit=10&page=${postPage}${postStatusFilter ? `&status=${encodeURIComponent(postStatusFilter)}` : ""}${postOriginFilter ? `&origin=${encodeURIComponent(postOriginFilter)}` : ""}${postSearch ? `&q=${encodeURIComponent(postSearch)}` : ""}`)),
      apiFetch(adminUrl("/audit?limit=20")),
      apiFetch(adminUrl("/accounts")),
      apiFetch(adminUrl("/metrics")),
    ]);
    const [sourceData, jobData, automationData, postData, auditData, accountData, metricsData] = await Promise.all([
      readResponse(sourceResponse),
      readResponse(jobResponse),
      readResponse(automationResponse),
      readResponse(postResponse),
      readResponse(auditResponse),
      readResponse(accountResponse),
      readResponse(metricsResponse),
    ]);
    setSources(sourceData);
    setJobs(jobData.jobs);
    setAutomation(automationData);
    setAdminPosts(postData.posts);
    setAdminPostPages(Math.max(1, postData.pages || 1));
    setAuditEvents(auditData);
    setAccounts(accountData);
    setMetrics(metricsData);
  }, [postStatusFilter, postOriginFilter, postSearch, postPage]);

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
      await refreshAfterAction("The failed job was queued for retry.");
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

  const updatePostStatus = async (post, action) => {
    setError("");
    setNotice("");
    if (
      ["unpublish", "archive"].includes(action) &&
      !window.confirm(
        action === "archive"
          ? "Archive this post? It will be removed from public pages."
          : "Unpublish this post? It will be removed from public pages."
      )
    ) {
      return;
    }
    try {
      await request(`/posts/${encodeURIComponent(post.id)}/${action}`, {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken },
      });
      await refreshAfterAction(action === "restore" ? "Post restored as a draft." : `Post ${action}ed.`);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const inspectPost = async (post) => {
    setError("");
    try {
      setSelectedPost(await request(`/posts/${encodeURIComponent(post.id)}`));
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
      await request(`/posts/${encodeURIComponent(selectedPost.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({
          title: selectedPost.title, excerpt: selectedPost.excerpt, body: selectedPost.body,
          category: selectedPost.category, cover: selectedPost.cover,
          tags: selectedPost.tags,
        }),
      });
      await refreshAfterAction("Post changes saved to a new revision.");
      setSelectedPost(null);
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

  return (
    <main className="writer-dashboard admin-sources">
      <header className="writer-dashboard-header">
        <div>
          <p className="eyebrow">ADMIN WORKSPACE</p>
          <h1>News sources</h1>
          <p>Configure RSS sources and review ingestion runs.</p>
        </div>
      </header>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status">{notice}</p>}

      <section aria-labelledby="automation-title" className="admin-panel">
        <h2 id="automation-title">Automatic publishing</h2>
        <label className="admin-category-option">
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
        <label htmlFor="automation-time">Daily run time (UTC)</label>
        <input
          id="automation-time"
          onChange={(event) =>
            setAutomation((current) => ({
              ...current,
              dailyRunTimeUtc: event.target.value,
            }))
          }
          onBlur={() =>
            updateAutomation(
              { dailyRunTimeUtc: automation.dailyRunTimeUtc },
              "Automation run time updated."
            )
          }
          pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
          value={automation.dailyRunTimeUtc}
        />
      </section>

      <section aria-labelledby="metrics-title" className="admin-panel">
        <h2 id="metrics-title">Pipeline · last 24 hours</h2>
        {metrics && <dl className="admin-metrics-grid">
          <div><dt>Fresh source items</dt><dd>{metrics.freshItems}</dd></div>
          <div><dt>Candidate stories</dt><dd>{metrics.candidateStories}</dd></div>
          <div><dt>Ambiguous matches</dt><dd>{metrics.ambiguousStories}</dd></div>
          <div><dt>AI posts published</dt><dd>{metrics.publishedAutomated}</dd></div>
          <div><dt>Failed jobs</dt><dd>{metrics.failedJobs}</dd></div>
          <div><dt>Jobs created</dt><dd>{metrics.totalJobs}</dd></div>
        </dl>}
      </section>

      <section aria-labelledby="admin-posts-title" className="admin-panel">
        <h2 id="admin-posts-title">Posts</h2>
        <label htmlFor="admin-post-search">Search by title</label>
        <input id="admin-post-search" onChange={(event) => { setPostSearch(event.target.value); setPostPage(1); }} placeholder="Search posts" type="search" value={postSearch} />
        <div className="admin-post-filters">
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
        {!isLoading && adminPosts.length === 0 && <p>No posts found.</p>}
        <div className="admin-source-list">
          {adminPosts.map((post) => (
            <article className="admin-source-card" key={post.id}>
              <div>
                <span className={`post-status post-status-${post.status}`}>{post.status}</span>
                {post.origin === "automated" && <span className="admin-system-label">Automated</span>}
                <h3>{post.title || "Untitled post"}</h3>
                <p>{post.category} · {post.author} · updated {post.updatedAt ? new Date(post.updatedAt).toLocaleDateString() : "date unavailable"}</p>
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
                {post.validationResult && <p>{post.validationResult}</p>}
              </div>
              <div className="admin-source-actions">
                <button onClick={() => inspectPost(post)} type="button">Preview / edit</button>
                {post.status !== "published" && (
                  <button onClick={() => updatePostStatus(post, "publish")} type="button">Publish</button>
                )}
                {post.status === "published" && (
                  <button onClick={() => updatePostStatus(post, "unpublish")} type="button">Unpublish</button>
                )}
                {post.status !== "archived" && (
                  <button onClick={() => updatePostStatus(post, "archive")} type="button">Archive</button>
                )}
                {post.status === "archived" && (
                  <button onClick={() => updatePostStatus(post, "restore")} type="button">Restore as draft</button>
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
              <h3 id="admin-post-detail-title">{selectedPost.status === "published" ? "Edit published post" : "Edit post"}</h3>
              <button onClick={() => setSelectedPost(null)} type="button">Close</button>
            </div>
            <form className="post-editor-form" onSubmit={saveSelectedPost}>
              <label htmlFor="admin-edit-title">Title</label><input id="admin-edit-title" maxLength="180" onChange={(event) => updateSelectedPost("title", event.target.value)} value={selectedPost.title} />
              <label htmlFor="admin-edit-excerpt">Excerpt</label><textarea id="admin-edit-excerpt" maxLength="400" onChange={(event) => updateSelectedPost("excerpt", event.target.value)} value={selectedPost.excerpt} />
              <label htmlFor="admin-edit-category">Category</label><input id="admin-edit-category" onChange={(event) => updateSelectedPost("category", event.target.value)} value={selectedPost.category} />
              <label htmlFor="admin-edit-tags">Tags (comma separated)</label><input id="admin-edit-tags" onChange={(event) => updateSelectedPost("tags", event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean))} value={selectedPost.tags.join(", ")} />
              <label htmlFor="admin-edit-cover">Cover URL</label><input id="admin-edit-cover" onChange={(event) => updateSelectedPost("cover", event.target.value)} value={selectedPost.cover} />
              <label htmlFor="admin-edit-body">Body</label><textarea id="admin-edit-body" onChange={(event) => updateSelectedPost("body", event.target.value)} rows="12" value={selectedPost.body} />
              {selectedPost.validationResult && <p>Validation: {selectedPost.validationResult}</p>}
              {selectedPost.modelMetadata && <p>Model: {selectedPost.modelMetadata.provider || "unknown"} · {selectedPost.modelMetadata.model || "unknown"} · prompt {selectedPost.modelMetadata.promptVersion || "unknown"}{selectedPost.modelMetadata.usage?.totalTokenCount != null ? ` · ${selectedPost.modelMetadata.usage.totalTokenCount} tokens` : ""}</p>}
              {selectedPost.sources?.length > 0 && <aside className="source-links"><h4>Supporting sources</h4><ul>{selectedPost.sources.map((source) => <li key={source.id}><a href={source.url} rel="noreferrer" target="_blank">{source.publisher}: {source.headline}</a></li>)}</ul></aside>}
              <div className="post-preview"><h4>Preview</h4><h2>{selectedPost.title}</h2><p>{selectedPost.excerpt}</p><div className="post-body"><MarkdownBody>{selectedPost.body}</MarkdownBody></div></div>
              <button disabled={isPostSaving} type="submit">{isPostSaving ? "Saving…" : "Save revision"}</button>
            </form>
          </section>
        )}
      </section>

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
          <label htmlFor="source-limit">Maximum items per run</label>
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
                  {source.categories.join(", ")} · every {source.pollingIntervalMinutes} min
                </p>
                <p>
                  Last run: {source.lastFetchAt
                    ? `${new Date(source.lastFetchAt).toLocaleString()} (${source.lastFetchStatus})`
                    : "Not run yet"}
                </p>
                {source.lastFetchError && (
                  <p className="form-error">{source.lastFetchError}</p>
                )}
              </div>
              <div className="admin-source-actions">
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
      </section>

      <section aria-labelledby="ingestion-jobs-title" className="admin-panel">
        <h2 id="ingestion-jobs-title">Recent ingestion jobs</h2>
        {!isLoading && jobs.length === 0 && <p>No ingestion jobs yet.</p>}
        <div className="admin-job-list">
          {jobs.map((job) => (
            <article className="admin-job-card" key={job.id}>
              <div>
                <span className={`post-status post-status-${job.status}`}>{job.status}</span>
                <p>{job.type} · attempt {job.attemptCount}</p>
                <p>{new Date(job.runAt).toLocaleString()}</p>
                {job.lastError && <p className="form-error">{job.lastError}</p>}
              </div>
              {["failed", "expired"].includes(job.status) && (
                <button onClick={() => retryJob(job)} type="button">
                  Retry
                </button>
              )}
            </article>
          ))}
        </div>
      </section>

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
      </section>

      <section aria-labelledby="audit-history-title" className="admin-panel">
        <h2 id="audit-history-title">Audit history</h2>
        {!isLoading && auditEvents.length === 0 && <p>No audit events yet.</p>}
        <div className="admin-job-list">
          {auditEvents.map((event) => (
            <article className="admin-job-card" key={event.id}>
              <div>
                <strong>{event.action}</strong>
                <p>{event.actor} · {new Date(event.createdAt).toLocaleString()}</p>
                {event.targetId && <p>{event.targetType}: {event.targetId}</p>}
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}

export default AdminSources;
