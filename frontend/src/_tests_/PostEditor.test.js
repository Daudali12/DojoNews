import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import PostEditor from "./pages/PostEditor";

const responseWith = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

function renderEditor(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="/dashboard/posts/new" element={<PostEditor />} />
          <Route path="/dashboard/posts/:id/edit" element={<PostEditor />} />
          <Route
            path="/dashboard/posts"
            element={<PublishResult />}
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );
}

function PublishResult() {
  const location = useLocation();
  const publishedPost = location.state?.publishedPost;
  return (
    <main>
      <p>{location.state?.notice}</p>
      {publishedPost && <Link to={publishedPost.url}>View “{publishedPost.title}” live</Link>}
    </main>
  );
}

afterEach(() => jest.restoreAllMocks());

test("shows publish validation beside the missing title and keeps editor input", async () => {
  const fetchMock = jest.spyOn(global, "fetch");
  renderEditor("/dashboard/posts/new");

  fireEvent.change(screen.getByLabelText("Story (required to publish)"), {
    target: { value: "Draft text is retained while title validation is shown." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));

  expect(await screen.findByText("Add a title before publishing.")).toBeInTheDocument();
  expect(screen.getByLabelText("Title")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByLabelText("Story (required to publish)"))
    .toHaveValue("Draft text is retained while title validation is shown.");
  expect(document.activeElement).toBe(screen.getByLabelText("Title"));
  expect(fetchMock).not.toHaveBeenCalled();
});

test("confirms edits to a published story are saved as a private revision", async () => {
  const published = {
    id: "post-1", slug: "public-story", status: "published", title: "Public title",
    excerpt: "Public excerpt", body: "Public body", category: "politics", tags: [], cover: "",
  };
  const fetchMock = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(responseWith(published))
    .mockResolvedValueOnce(responseWith({ ...published, title: "Private revision title" }));
  renderEditor("/dashboard/posts/post-1/edit");

  fireEvent.change(await screen.findByLabelText("Title"), {
    target: { value: "Private revision title" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save private revision" }));

  expect(await screen.findByText(
    "Revision saved privately. The live story is unchanged until you publish this revision."
  )).toHaveAttribute("role", "status");
  expect(fetchMock.mock.calls.map(([, options]) => options.method || "GET")).toEqual(["GET", "PATCH"]);
});

test("publishes a saved draft and links to the live story", async () => {
  const draft = {
    id: "post-2", slug: "ready-to-go-live", status: "draft", title: "Ready to go live",
    excerpt: "An excerpt", body: "A complete story body.", category: "politics", tags: [], cover: "",
  };
  const published = { ...draft, status: "published" };
  const fetchMock = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(responseWith(draft))
    .mockResolvedValueOnce(responseWith(published));
  renderEditor("/dashboard/posts/post-2/edit");

  fireEvent.click(await screen.findByRole("button", { name: "Publish" }));

  expect(await screen.findByText("“Ready to go live” was published.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View “Ready to go live” live" }))
    .toHaveAttribute("href", "/blogs/ready-to-go-live");
  expect(fetchMock.mock.calls.map(([url, options]) => [
    String(url).split("/api/dashboard/posts")[1],
    options.method || "GET",
  ])).toEqual([
    ["/post-2", "GET"],
    ["/post-2/publish", "POST"],
  ]);
});

test("focuses the story field when the server reports a missing body", async () => {
  const draft = {
    id: "post-3", slug: "incomplete-story", status: "draft", title: "Incomplete story",
    excerpt: "", body: "A story body.", category: "politics", tags: [], cover: "",
  };
  jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(responseWith(draft))
    .mockResolvedValueOnce(responseWith({ error: "Add story text before publishing." }, 400));
  renderEditor("/dashboard/posts/post-3/edit");

  fireEvent.click(await screen.findByRole("button", { name: "Publish" }));

  const storyField = await screen.findByLabelText("Story (required to publish)");
  expect(await screen.findByText("Add story text before publishing.")).toBeInTheDocument();
  expect(storyField).toHaveAttribute("aria-invalid", "true");
  expect(document.activeElement).toBe(storyField);
});

test("preserves comma-separated tags while typing and toggles live preview", async () => {
  renderEditor("/dashboard/posts/new");

  const tagsInput = screen.getByLabelText("Tags (comma separated)");
  fireEvent.change(tagsInput, { target: { value: "ai, policy, " } });
  expect(tagsInput).toHaveValue("ai, policy, ");

  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Preview test headline" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Preview" }));

  expect(await screen.findByLabelText("Story preview")).toBeInTheDocument();
  expect(screen.getByText("#ai")).toBeInTheDocument();
  expect(screen.getByText("#policy")).toBeInTheDocument();
});
