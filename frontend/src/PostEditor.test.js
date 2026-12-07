import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./AuthContext";
import PostEditor from "./PostEditor";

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
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );
}

afterEach(() => jest.restoreAllMocks());

test("shows publish validation beside the missing title and keeps editor input", async () => {
  const fetchMock = jest.spyOn(global, "fetch");
  renderEditor("/dashboard/posts/new");

  fireEvent.change(screen.getByLabelText("Story"), {
    target: { value: "Draft text is retained while title validation is shown." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));

  expect(await screen.findByText("Add a title before publishing.")).toBeInTheDocument();
  expect(screen.getByLabelText("Title")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByLabelText("Story")).toHaveValue("Draft text is retained while title validation is shown.");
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
