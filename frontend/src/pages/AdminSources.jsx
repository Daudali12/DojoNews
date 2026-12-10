// AdminSources.jsx - Restructured to import utility functions
import React, { useCallback, useEffect, useRef, useState } from "react";
import ArticleView from "../components/blog/ArticleView";
import { adminUrl, apiFetch } from "../api";
import { useAuth } from "../context/AuthContext";
import { convertClockTime, utcToPakistanTime, pakistanTimeToUtc } from "../utils/convertClockTime";
import { parseTags } from "../utils/parseTags";
import { readResponse } from "../agent/agentApi";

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

function AdminSources() {
  const { csrfToken } = useAuth();
  const [activeTab, setActiveTab] = useState("overview");
  const [sources, setSources] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [jobsPage, setJobsPage] = useState(1);
  const [jobsPages, setJobsPages] = useState(1);
  const [jobStatusFilter, setJobStatusFilter] = "";
  const [form, setForm] = useState(emptyForm);
  const [editingSource, setEditingSource] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [automation, setAutomation] = useState({ enabled: false, dailyRunTimeUtc: "09:00" });
  const [scheduleSaveStatus, setScheduleSaveStatus] = useState("idle");
  const [runPipelineStatus, setRunPipelineStatus] = useState("idle");
  const [adminPosts, setAdminPosts] = useState([]);
  const [adminPostTotal, setAdminPostTotal] = useState(0);
  const [adminPostPages, setAdminPostPages] = useState(1);
  const [auditEvents, setAuditEvents] = useState([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPages, setAuditPages] = useState(1);
  const [postStatusFilter, setPostStatusFilter] = "";
  const [postOriginFilter, setPostOriginFilter] = "";
  const [postSearch, setPostSearch] = "";
  const [postSearchQuery, setPostSearchQuery] = "";
  const [postPage, setPostPage] = useState(1);
  const [selectedPost, setSelectedPost] = useState(null);
  const [selectedPostMode, setSelectedPostMode] = useState("preview");
  const [selectedTagsInput, setSelectedTagsInput] = useState("");
  const [isPostSaving, setIsPostSaving] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [jobAlert, setJobAlert] = useState([]);
  const knownJobAlertStatuses = useRef(null);
  const jobAlertPollIntervalMs = 30000;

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
    ] = await Promise.all([
      apiFetch(adminUrl("/sources")),
      apiFetch(adminUrl("/jobs?" + jobsParams.toString())),
      apiFetch(adminUrl("/automation")),
      apiFetch(adminUrl("/posts?" + postsParams.toString())),
      apiFetch(adminUrl("/audit?limit=10&page=" + auditPage)),
      apiFetch(adminUrl("/accounts")),
      apiFetch(adminUrl("/metrics")),
    ]);
    const [
      sourceData,
      jobData,
      automationData,
      postData,
      auditData,
      accountData,
      metricsData,
    ] = await Promise.all([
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
    setJobsPages(Math.max(1, jobData.pages || 1));
    setAutomation(automationData);
    setAdminPosts(postData.posts);
    setAdminPostTotal(postData.total || 0);
    setAdminPostPages(Math.max(1, postData.pages || 1));
    setAuditEvents(auditData.events);
    setAuditPages(Math.max(1, auditData.pages || 1));
    setAccounts(accountData);
    setMetrics(metricsData);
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
    if (!confirmAction) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setConfirmAction(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmAction]);
}

export default AdminSources;