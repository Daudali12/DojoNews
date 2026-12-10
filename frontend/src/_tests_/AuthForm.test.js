import "@testing-library/jest-dom";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AuthForm from "./components/auth/AuthForm";

const mockLogin = jest.fn();

jest.mock("./context/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    isLoading: false,
    login: mockLogin,
    register: jest.fn(),
    csrfToken: "test-csrf-token",
  }),
}));

afterEach(() => {
  jest.useRealTimers();
  mockLogin.mockReset();
});

test("shows and counts down the login cooldown after a rate-limit response", async () => {
  jest.useFakeTimers();
  const rateLimitError = new Error("Too many attempts. Try again later.");
  rateLimitError.retryAfterSeconds = 65;
  mockLogin.mockRejectedValueOnce(rateLimitError);

  render(
    <MemoryRouter initialEntries={["/login"]}>
      <AuthForm mode="login" />
    </MemoryRouter>
  );

  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "writer@example.com" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "test-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Too many attempts. Try again later."
  );
  expect(screen.getByRole("status")).toHaveTextContent("1:05");
  expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();

  await act(async () => {
    jest.advanceTimersByTime(1000);
  });

  expect(screen.getByRole("status")).toHaveTextContent("1:04");

  await act(async () => {
    jest.advanceTimersByTime(65_000);
  });

  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
});
