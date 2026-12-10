import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BlogIndex from "./pages/BlogIndex";

afterEach(() => {
  jest.restoreAllMocks();
});

const responseWith = (overrides = {}) => ({
  ok: true,
  json: async () => ({
    posts: [],
    categories: [],
    page: 1,
    pages: 1,
    total: 0,
    ...overrides,
  }),
});

test("lists published stories using the paginated API response", async () => {
  jest.spyOn(global, "fetch").mockResolvedValue(
    responseWith({
      posts: [
        {
          id: "post-1",
          slug: "first-story",
          title: "A first story",
          excerpt: "A short preview of the article.",
          author: "Amina",
          aiGenerated: true,
        },
      ],
      categories: ["world"],
      total: 1,
    })
  );

  render(
    <MemoryRouter>
      <BlogIndex />
    </MemoryRouter>
  );

  expect(
    await screen.findByRole("link", { name: /A first story/ })
  ).toHaveAttribute("href", "/blogs/first-story");
  expect(screen.getByText("A short preview of the article.")).toBeInTheDocument();
  expect(screen.getByText("AI-generated article")).toBeInTheDocument();
  expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
});

test("shows a clear empty state when no stories are published", async () => {
  jest.spyOn(global, "fetch").mockResolvedValue(responseWith());

  render(
    <MemoryRouter>
      <BlogIndex />
    </MemoryRouter>
  );

  expect(
    await screen.findByText("No stories published yet")
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Become a writer" })).toHaveAttribute(
    "href",
    "/register"
  );
});

test("updates the search filter and clears pagination", async () => {
  const fetchMock = jest
    .spyOn(global, "fetch")
    .mockResolvedValue(responseWith({ page: 3, pages: 4, total: 20 }));

  render(
    <MemoryRouter initialEntries={["/blogs?page=3&category=world"]}>
      <BlogIndex />
    </MemoryRouter>
  );

  fireEvent.change(await screen.findByLabelText("Search stories"), {
    target: { value: "election" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));

  expect(
    await screen.findByText("No matching stories")
  ).toBeInTheDocument();
  expect(fetchMock).toHaveBeenLastCalledWith(
    expect.stringContaining("?category=world&q=election"),
    expect.objectContaining({ credentials: "include" })
  );
  expect(fetchMock).not.toHaveBeenLastCalledWith(
    expect.stringContaining("page=3"),
    expect.anything()
  );
});
