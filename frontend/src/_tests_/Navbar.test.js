import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Navbar from "../components/layout/Navbar";
import HomePage from "../pages/HomePage";

afterEach(() => jest.restoreAllMocks());

jest.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: null, authError: "", logout: jest.fn() }),
}));

function CurrentLocation() {
  const location = useLocation();
  return <p data-testid="current-location">{location.pathname}{location.search}</p>;
}

test("category navigation uses the current homepage filters", () => {
  render(
    <MemoryRouter initialEntries={["/news"]}>
      <Navbar />
      <Routes>
        <Route path="*" element={<CurrentLocation />} />
      </Routes>
    </MemoryRouter>
  );

  fireEvent.click(screen.getByRole("link", { name: "Cybersecurity" }));

  expect(screen.getByTestId("current-location")).toHaveTextContent(
    "/news?category=cybersecurity"
  );
  expect(screen.getByRole("link", { name: "Cybersecurity" })).toHaveClass(
    "is-active"
  );
});

test("homepage category navigation updates the visible news filter", async () => {
  jest.spyOn(global, "fetch").mockImplementation(async () => ({
    ok: true,
    json: async () => ({ articles: [], posts: [], page: 1, pages: 1 }),
  }));

  render(
    <MemoryRouter initialEntries={["/news"]}>
      <Navbar />
      <HomePage />
    </MemoryRouter>
  );

  fireEvent.click(screen.getByRole("link", { name: "Cybersecurity" }));

  await waitFor(() => {
    expect(screen.getByLabelText("Category")).toHaveValue("cybersecurity");
  });
});
