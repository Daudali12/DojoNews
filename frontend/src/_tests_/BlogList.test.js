import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import BlogList from "./components/blog/BlogList";

function LocationState() {
  const location = useLocation();
  return <p data-testid="return-location">{location.state?.backTo || "missing"}</p>;
}

test("keeps public search and filters when a reader opens a story", () => {
  render(
    <MemoryRouter initialEntries={["/blogs?q=election&category=politics&page=2"]}>
      <Routes>
        <Route path="/blogs" element={<BlogList blogs={[{ id: "one", slug: "story-one", title: "Story one", author: "Writer", cover: "https://example.com/cover.jpg" }]} title="Stories" />} />
        <Route path="/blogs/:slug" element={<LocationState />} />
      </Routes>
    </MemoryRouter>
  );

  expect(screen.getByRole("heading", { name: "Story one" }).closest(".story-card-cover")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("link", { name: /Story one/ }));
  expect(screen.getByTestId("return-location")).toHaveTextContent(
    "/blogs?q=election&category=politics&page=2"
  );
});
