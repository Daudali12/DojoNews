import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import ArticleView from "./components/blog/ArticleView";

test("overlays the published story title on its cover image", () => {
  const { container } = render(
    <ArticleView
      article={{
        title: "Published story",
        cover: "https://example.com/cover.jpg",
        body: "Story body",
      }}
    />
  );

  const heading = screen.getByRole("heading", { name: "Published story" });
  expect(heading.closest(".article-cover")).toBeInTheDocument();
  expect(container.querySelector(".article-cover img")).toHaveAttribute(
    "src",
    "https://example.com/cover.jpg"
  );
});
