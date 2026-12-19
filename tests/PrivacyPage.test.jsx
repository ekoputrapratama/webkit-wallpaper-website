import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, it, expect } from "vitest";
import PrivacyPage from "../src/components/PrivacyPage";

describe("PrivacyPage", () => {
  it("covers the app and the site and gives a contact address", () => {
    render(
      <MemoryRouter>
        <PrivacyPage />
      </MemoryRouter>
    );
    expect(screen.getByRole("heading", { name: "Privacy Policy" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "The WebWallpaper desktop app" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "This website" })).toBeInTheDocument();
    const mail = screen.getAllByRole("link", { name: "mixaline27@gmail.com" });
    expect(mail[0]).toHaveAttribute("href", "mailto:mixaline27@gmail.com");
  });
});
