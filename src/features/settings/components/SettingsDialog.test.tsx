import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { renderWithBoard } from "@/test/render";
import { SettingsDialog } from "./SettingsDialog";

describe("SettingsDialog", () => {
  it("switches sections and closes", async () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    const onTab = vi.fn();
    const onClose = vi.fn();
    const { user } = renderWithBoard(<SettingsDialog tab="projects" onTab={onTab} onClose={onClose} onAddProject={() => {}} />);
    expect(screen.getByRole("button", { name: "Projects" })).toHaveAttribute("aria-current", "page");
    await user.click(screen.getByRole("button", { name: "Checks & alerts" }));
    expect(onTab).toHaveBeenCalledWith("checks");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });
});
