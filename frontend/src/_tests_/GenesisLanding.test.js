import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import GenesisLanding from "../pages/GenesisLanding";

test("shows Genesis landing content and expands FAQ answers", () => {
  render(<GenesisLanding />);

  expect(
    screen.getByRole("heading", {
      name: "Build, Deploy & Talk to AI Agents in Seconds.",
    })
  ).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Autonomous Agents" })).toBeInTheDocument();
  expect(screen.getByText("$19")).toBeInTheDocument();
  expect(screen.getByText("$49")).toBeInTheDocument();
  expect(screen.getByText("$149")).toBeInTheDocument();

  const secondQuestion = screen.getByRole("button", {
    name: /What is PrebuiltUI and how does it help developers and designers/,
  });
  fireEvent.click(secondQuestion);

  expect(secondQuestion).toHaveAttribute("aria-expanded", "true");
  expect(
    screen.getByText(/ready-made, customizable UI building blocks and agent workflows/)
  ).toBeInTheDocument();
});
