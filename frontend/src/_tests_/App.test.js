import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import App from "../App";

test("shows the Genesis landing page at the root route", () => {
  window.history.pushState({}, "", "/");

  render(<App />);

  expect(
    screen.getByRole("heading", {
      name: "Build, Deploy & Talk to AI Agents in Seconds.",
    })
  ).toBeInTheDocument();
});

test("shows the not-found page for unknown routes", () => {
  window.history.pushState({}, "", "/unknown-page");

  render(<App />);

  expect(screen.getByText("That page cannot be found")).toBeInTheDocument();
});

test("redirects unauthenticated writers to sign in", async () => {
  window.history.pushState({}, "", "/dashboard/posts");

  render(<App />);

  expect(
    await screen.findByRole("heading", { name: "Welcome back" })
  ).toBeInTheDocument();
});

test("redirects unauthenticated visitors from admin pages to sign in", async () => {
  window.history.pushState({}, "", "/admin/sources");

  render(<App />);

  expect(
    await screen.findByRole("heading", { name: "Welcome back" })
  ).toBeInTheDocument();
});
