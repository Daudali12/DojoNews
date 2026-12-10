import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import NewsCard from "./components/news/NewsCard";

test("shows topic artwork when the publisher image cannot load", () => {
  const { container } = render(
    <NewsCard
      article={{
        id: "story-1",
        title: "A sample story",
        description: "A short description.",
        imageUrl: "https://media.example/story.jpg",
        source: "Example News",
        publishedAt: null,
        language: "en",
        link: "https://media.example/story",
      }}
      imageCategory="ai"
    />
  );

  fireEvent.error(container.querySelector("img"));

  expect(container.querySelector("img")).toHaveAttribute(
    "data-image-fallback",
    "true"
  );
  expect(container.querySelector("img").getAttribute("src")).not.toBe(
    "https://media.example/story.jpg"
  );
  expect(screen.queryByText("PHOTO UNAVAILABLE")).not.toBeInTheDocument();
});

test("shows topic artwork when an article has no image URL", () => {
  const { container } = render(
    <NewsCard
      article={{
        id: "story-2",
        title: "Markets rally",
        description: "",
        imageUrl: null,
        source: "Example News",
        publishedAt: null,
        language: "en",
        link: "https://media.example/story",
      }}
      imageCategory="markets"
    />
  );

  expect(container.querySelector("img")).toHaveAttribute(
    "data-image-fallback",
    "true"
  );
  expect(container.querySelector("img")).toHaveAttribute("src");
});
