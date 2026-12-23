import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { renderWithBoard } from "@/test/render";
import { SettingsPage } from "./SettingsPage";

describe("SettingsPage", () => {
  it("shows the chosen section and switches to another", async () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    const onTab = vi.fn();
    const { user } = renderWithBoard(<SettingsPage tab="github" onTab={onTab} />);
    expect(screen.getByRole("button", { name: "GitHub" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("region", { name: "GitHub" })).toHaveTextContent("Use my gh login");
    await user.click(screen.getByRole("button", { name: "Checks & alerts" }));
    expect(onTab).toHaveBeenCalledWith("checks");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens on any section", () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    renderWithBoard(<SettingsPage tab="sources" onTab={() => {}} />);
    expect(screen.getByRole("button", { name: "Sources" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("region", { name: "Sources" })).toHaveTextContent("X API token");
  });

  it("leaves what belongs to one project to its own settings", () => {
    renderWithBoard(<SettingsPage tab="services" onTab={() => {}} />);
    for (const name of ["Projects", "Software", "Your endpoints"]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("has a section for services", () => {
    renderWithBoard(<SettingsPage tab="services" onTab={() => {}} />);
    expect(screen.getByRole("region", { name: "Services" })).toHaveTextContent("Add a service");
  });
});
