import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import BlogIndex from "./BlogIndex";

afterEach(() => {
  jest.restoreAllMocks();
});

test("lists saved blog posts with links to their detail pages", async () => {
  jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    json: async () => [
      {
        id: "post-1",
        title: "A first story",
        body: "A short preview of the article.",
        author: "Amina",
      },
    ],
  });

  render(
    <MemoryRouter>
      <BlogIndex />
    </MemoryRouter>
  );

  expect(
    await screen.findByRole("link", { name: /A first story/ })
  ).toHaveAttribute("href", "/blogs/post-1");
  expect(screen.getByText("A short preview of the article.")).toBeInTheDocument();
});

test("shows a clear empty state when no blog posts exist", async () => {
  jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    json: async () => [],
  });

  render(
    <MemoryRouter>
      <BlogIndex />
    </MemoryRouter>
  );

  expect(
    await screen.findByText("No stories published yet")
  ).toBeInTheDocument();
});
