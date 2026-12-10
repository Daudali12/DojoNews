import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import HomePage from "./pages/HomePage";

afterEach(() => jest.restoreAllMocks());

function BackLocation() {
  const location = useLocation();
  return <p data-testid="back-location">{location.state?.backTo || "missing"}</p>;
}

test("paginates published stories on the homepage and keeps the news category", async () => {
  const fetchMock = jest.spyOn(global, "fetch").mockImplementation(async (url) => {
    if (String(url).includes("/api/posts")) {
      const page = new URL(String(url)).searchParams.get("page");
      return {
        ok: true,
        json: async () => ({
          posts: [{
            id: `post-${page}`,
            slug: `story-${page}`,
            title: `Story page ${page}`,
            category: "politics",
            cover: "https://example.com/cover.jpg",
          }],
          page: Number(page),
          pages: 2,
        }),
      };
    }
    return { ok: true, json: async () => ({ articles: [] }) };
  });

  render(
    <MemoryRouter initialEntries={["/?category=ai"]}>
      <HomePage />
    </MemoryRouter>
  );

  expect(
    screen.getByRole("heading", { name: "A considered look at a changing world." })
  ).toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: "Story page 1" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Story page 1" }).closest(".story-card-cover")).toBeInTheDocument();
  expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));

  expect(await screen.findByRole("heading", { name: "Story page 2" })).toBeInTheDocument();
  expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(
    expect.stringContaining("/api/posts?limit=3&page=2"),
    expect.objectContaining({ credentials: "include" })
  );
});

test("homepage story links preserve category and pagination when returning", async () => {
  jest.spyOn(global, "fetch").mockImplementation(async (url) => {
    if (String(url).includes("/api/posts")) {
      return {
        ok: true,
        json: async () => ({
          posts: [{ id: "post-2", slug: "story-2", title: "Story page 2", category: "politics" }],
          page: 2,
          pages: 2,
        }),
      };
    }
    return { ok: true, json: async () => ({ articles: [] }) };
  });

  render(
    <MemoryRouter initialEntries={["/?category=ai&storiesPage=2"]}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/blogs/:slug" element={<BackLocation />} />
      </Routes>
    </MemoryRouter>
  );

  fireEvent.click(await screen.findByRole("link", { name: "Story page 2" }));
  expect(screen.getByTestId("back-location")).toHaveTextContent(
    "/?category=ai&storiesPage=2"
  );
});
