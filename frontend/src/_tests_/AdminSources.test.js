import "@testing-library/jest-dom";
import { act } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminSources from "./pages/AdminSources";

jest.mock("./context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "admin-1", email: "admin@example.com", role: "admin" },
    csrfToken: "csrf-123",
  }),
}));

afterEach(() => jest.restoreAllMocks());

function mockAdminFetch(overrides = {}) {
  return jest.spyOn(global, "fetch").mockImplementation(async (url, options = {}) => {
    const target = String(url);
    if (options.method === "POST" && target.includes("/unpublish")) {
      return {
        ok: true,
        json: async () => ({ id: "post-1", status: "draft" }),
      };
    }
    if (target.includes("/api/admin/sources")) {
      return { ok: true, json: async () => overrides.sources || [] };
    }
    if (target.includes("/api/admin/jobs")) {
      const status = new URL(target).searchParams.get("status");
      const defaultJobs = overrides.jobs || [
        {
          id: "job-1",
          type: "generate-post",
          stage: "validate",
          targetName: "AI chip update",
          status: "failed",
          attemptCount: 1,
          maxAttempts: 5,
          totalAttemptCount: 1,
          manualRetryCount: 0,
          runAt: "2026-12-07T09:00:00Z",
          lastError: "Draft validation failed: unsupported claim.",
        },
      ];
      const jobs = status
        ? overrides.jobsByStatus?.[status] || []
        : defaultJobs;
      return {
        ok: true,
        json: async () => ({
          jobs,
          page: 1,
          pages: 1,
          total: jobs.length,
        }),
      };
    }
    if (target.includes("/api/admin/automation")) {
      if (options.method === "PATCH") {
        overrides.onAutomationPatch?.(JSON.parse(options.body));
        return { ok: true, json: async () => ({}) };
      }
      return {
        ok: true,
        json: async () =>
          overrides.automation || { enabled: false, dailyRunTimeUtc: "09:00" },
      };
    }
    if (target.includes("/api/admin/posts")) {
      return {
        ok: true,
        json: async () => ({
          posts: overrides.posts || [
            {
              id: "post-1",
              slug: "live-story",
              title: "Live story",
              status: "published",
              origin: "automated",
              category: "ai",
              author: "DojoNews AI",
              updatedAt: "2026-12-07T09:00:00Z",
              validationResult: "passed",
            },
          ],
          page: 1,
          pages: 1,
          total: 1,
        }),
      };
    }
    if (target.includes("/api/admin/audit")) {
      return { ok: true, json: async () => ({ events: [], page: 1, pages: 1, total: 0 }) };
    }
    if (target.includes("/api/admin/accounts")) {
      return { ok: true, json: async () => [] };
    }
    if (target.includes("/api/admin/metrics")) {
      return {
        ok: true,
        json: async () => ({
          freshItems: 5,
          candidateStories: 2,
          ambiguousStories: 0,
          publishedAutomated: 1,
          failedJobs: 1,
          quotaBlockedJobs: 0,
          providerThrottles: 0,
          validationFailures: 1,
          totalJobs: 3,
          stalledJobs: 0,
          repeatedSourceFailures: 0,
          workerHeartbeatStale: false,
          workerHeartbeatAt: "2026-12-07T09:00:00Z",
        }),
      };
    }
    return { ok: true, json: async () => ({}) };
  });
}

test("switches admin tabs, shows job stage, and explains unpublish before confirming", async () => {
  mockAdminFetch();
  render(
    <MemoryRouter>
      <AdminSources />
    </MemoryRouter>
  );

  expect(
    await screen.findByRole("button", { name: "Jobs (1 attention)" })
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", {
      name: "Job notifications: 1 job needs attention",
    })
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /^Jobs/i }));
  expect(await screen.findByText("Stage: validate")).toBeInTheDocument();
  expect(screen.getByText("AI chip update")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /Posts/i }));
  expect(await screen.findByText("Live story")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Unpublish" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  expect(screen.getByText(/removes it immediately from public listings/i)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Confirm unpublish" }));
  expect(await screen.findByText(/was unpublished and moved to draft/i)).toBeInTheDocument();
});

test("notification bell opens the jobs panel", async () => {
  mockAdminFetch();
  render(
    <MemoryRouter>
      <AdminSources />
    </MemoryRouter>
  );

  fireEvent.click(
    await screen.findByRole("button", {
      name: "Job notifications: 1 job needs attention",
    })
  );
  expect(
    screen.getByRole("heading", { name: "Recent automation and ingestion jobs" })
  ).toBeInTheDocument();
});

test("alerts for failed jobs that already exist when the admin page opens", async () => {
  mockAdminFetch({
    jobs: [],
    jobsByStatus: {
      failed: [
        {
          id: "job-existing",
          type: "generate-post",
          status: "failed",
          targetName: "Existing failed story",
        },
      ],
      "quota-blocked": [],
    },
  });
  render(
    <MemoryRouter>
      <AdminSources />
    </MemoryRouter>
  );

  expect(await screen.findByText(/Automation needs attention/)).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("Existing failed story");
});

test("alerts when a new failed job appears while the admin page is open", async () => {
  jest.useFakeTimers();
  try {
    const jobsByStatus = { failed: [], "quota-blocked": [] };
    mockAdminFetch({ jobs: [], jobsByStatus });
    render(
      <MemoryRouter>
        <AdminSources />
      </MemoryRouter>
    );

    await act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
    expect(
      screen.getByRole("button", { name: "Jobs (1 attention)" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Automation needs attention/)).not.toBeInTheDocument();

    jobsByStatus.failed.push({
      id: "job-new",
      type: "generate-post",
      status: "failed",
      targetName: "New story draft",
    });
    jobsByStatus["quota-blocked"].push({
      id: "job-quota",
      type: "generate-post",
      status: "quota-blocked",
      targetName: "Quota-limited story",
    });

    await act(async () => {
      jest.advanceTimersByTime(30000);
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });

    expect(screen.getByRole("alert")).toHaveTextContent("2 jobs failed or were blocked by quota");
    expect(screen.getByRole("alert")).toHaveTextContent("New story draft, Quota-limited story");
    fireEvent.click(screen.getByRole("button", { name: "View jobs" }));
    expect(screen.getByRole("heading", { name: "Recent automation and ingestion jobs" })).toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});

test("shows Pakistan local time and saves the equivalent UTC schedule", async () => {
  const updates = [];
  mockAdminFetch({
    automation: { enabled: true, dailyRunTimeUtc: "13:32" },
    onAutomationPatch: (payload) => updates.push(payload),
  });
  render(
    <MemoryRouter>
      <AdminSources />
    </MemoryRouter>
  );

  const timeInput = await screen.findByLabelText("Daily run time (Pakistan time)");
  await waitFor(() => expect(timeInput).toHaveValue("18:32"));

  fireEvent.change(timeInput, { target: { value: "02:15" } });
  fireEvent.click(screen.getByRole("button", { name: /Save schedule/ }));
  await waitFor(() => {
    expect(updates).toContainEqual({ dailyRunTimeUtc: "21:15" });
  });
  await waitFor(() => {
    expect(screen.getByRole("button", { name: /Save schedule|Saved/ })).not.toBeDisabled();
  });

  fireEvent.change(timeInput, { target: { value: "19:45" } });
  fireEvent.click(screen.getByRole("button", { name: /Save schedule|Saved/ }));

  await waitFor(() => {
    expect(updates).toContainEqual({ dailyRunTimeUtc: "14:45" });
  });
});

