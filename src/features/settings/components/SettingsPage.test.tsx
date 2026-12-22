import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { renderWithBoard } from "@/test/render";
import { SettingsPage } from "./SettingsPage";

describe("SettingsPage", () => {
  it("shows the chosen section and switches to another", async () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    const onTab = vi.fn();
    const { user } = renderWithBoard(<SettingsPage tab="projects" onTab={onTab} onAddProject={() => {}} />);
    expect(screen.getByRole("button", { name: "Projects" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("region", { name: "Projects" })).toHaveTextContent("GitHub repository");
    await user.click(screen.getByRole("button", { name: "Checks & alerts" }));
    expect(onTab).toHaveBeenCalledWith("checks");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens on any section", () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    renderWithBoard(<SettingsPage tab="sources" onTab={() => {}} onAddProject={() => {}} />);
    expect(screen.getByRole("button", { name: "Sources" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("region", { name: "Sources" })).toHaveTextContent("X API token");
  });

  it("has a section for services", () => {
    renderWithBoard(<SettingsPage tab="services" onTab={() => {}} onAddProject={() => {}} />);
    expect(screen.getByRole("region", { name: "Services" })).toHaveTextContent("Add a service");
  });
});
