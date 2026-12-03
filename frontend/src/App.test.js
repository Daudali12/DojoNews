import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import App from "./App";

test("shows the not-found page for unknown routes", () => {
  window.history.pushState({}, "", "/unknown-page");

  render(<App />);

  expect(screen.getByText("That page cannot be found")).toBeInTheDocument();
});
