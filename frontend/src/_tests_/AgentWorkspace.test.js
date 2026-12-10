import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AgentWorkspace from "../pages/agent/AgentWorkspace";

jest.mock("../context/AuthContext", () => ({
  useAuth: () => ({ csrfToken: "test-csrf-token" }),
}));

const responseWith = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(body),
});

afterEach(() => jest.restoreAllMocks());

test("adds an editorial task through the authenticated agent API", async () => {
  const fetchMock = jest.spyOn(global, "fetch").mockImplementation((url, options = {}) => {
    if (String(url).includes("/items?")) {
      return Promise.resolve(responseWith({ items: [] }));
    }
    if (String(url).endsWith("/workflows?limit=20")) {
      return Promise.resolve(responseWith({ workflows: [] }));
    }
    if (options.method === "POST" && String(url).endsWith("/items")) {
      return Promise.resolve(responseWith({
        id: "task-1",
        title: JSON.parse(options.body).title,
        description: "",
        status: "open",
        tags: [],
        relatedPostIds: [],
        dueAt: null,
      }, 201));
    }
    throw new Error(`Unexpected request: ${options.method || "GET"} ${url}`);
  });

  render(
    <MemoryRouter>
      <AgentWorkspace />
    </MemoryRouter>
  );

  expect(screen.getByLabelText("What should the assistant prepare?")).toHaveAttribute(
    "placeholder",
    "Describe the actions you want the assistant to prepare"
  );
  expect(screen.queryByText(/Offline demo commands/)).not.toBeInTheDocument();

  const title = await screen.findByLabelText("New task");
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Add task" })).toBeEnabled();
  });
  fireEvent.change(title, { target: { value: "Review source coverage" } });
  fireEvent.click(screen.getByRole("button", { name: "Add task" }));

  expect(await screen.findByText("Editorial task added to your workspace.")).toBeInTheDocument();
  expect(screen.getByText("Review source coverage")).toBeInTheDocument();
  await waitFor(() => {
    const createCall = fetchMock.mock.calls.find(([, options]) => options?.method === "POST");
    expect(createCall).toBeDefined();
    expect(createCall[1].headers.get("X-CSRF-Token")).toBe("test-csrf-token");
  });
});
