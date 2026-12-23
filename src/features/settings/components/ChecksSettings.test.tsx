import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeSettings, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ChecksSettings } from "./ChecksSettings";

describe("ChecksSettings", () => {
  it("saves each change on top of the other settings", async () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    const save = vi.spyOn(api, "setSettings").mockResolvedValue();
    const settings = makeSettings();
    const { user } = renderWithBoard(<ChecksSettings />, { snapshot: makeSnapshot({ settings }) });
    await user.selectOptions(screen.getByRole("combobox", { name: "Projects, advisories and feeds" }), "Every 6 hours");
    expect(save).toHaveBeenLastCalledWith({ ...settings, intervalMinutes: 360 });
    await user.selectOptions(screen.getByRole("combobox", { name: "X searches" }), "Once a day");
    expect(save).toHaveBeenLastCalledWith({ ...settings, xIntervalMinutes: 1440 });
    await user.click(screen.getByRole("checkbox", { name: /Warn about packages released/ }));
    expect(save).toHaveBeenLastCalledWith({ ...settings, releaseDates: false });
    await user.click(screen.getByRole("checkbox", { name: /National Vulnerability Database/ }));
    expect(save).toHaveBeenLastCalledWith({ ...settings, nvd: true });
    await user.click(screen.getByRole("checkbox", { name: /Check your code for risky patterns/ }));
    expect(save).toHaveBeenLastCalledWith({ ...settings, codeScan: false });
    await user.click(screen.getByRole("checkbox", { name: /Look for secrets in the git history/ }));
    expect(save).toHaveBeenLastCalledWith({ ...settings, secretHistory: false });
    await user.click(screen.getByRole("checkbox", { name: /Check the settings of your GitHub repositories/ }));
    expect(save).toHaveBeenLastCalledWith({ ...settings, repoSettings: true });
    await user.click(screen.getByRole("checkbox", { name: /Check this computer/ }));
    expect(save).toHaveBeenLastCalledWith({ ...settings, machine: false });
    await user.click(screen.getByRole("checkbox", { name: /Look up editor extensions/ }));
    expect(save).toHaveBeenLastCalledWith({ ...settings, extensionLookup: true });
    await user.click(screen.getByRole("checkbox", { name: /Check for new versions of the app/ }));
    expect(save).toHaveBeenLastCalledWith({ ...settings, updates: false });
    await user.click(screen.getByRole("checkbox", { name: "Notify me when something new needs action" }));
    expect(save).toHaveBeenLastCalledWith({ ...settings, notifications: false });
  });

  it("says what the last check of this computer found", () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    const machine = { scanned: 1, tools: 12, extensions: 1, mcpServers: 0, credentials: 2 };
    renderWithBoard(<ChecksSettings />, { snapshot: makeSnapshot({ machine }) });
    expect(screen.getByText(/Last check: 12 tools, 1 extension, 0 MCP servers, 2 stored credentials\./)).toBeInTheDocument();
  });

  it("says whether Opengrep adds deeper code checks", () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    const { unmount } = renderWithBoard(<ChecksSettings />);
    expect(screen.getByRole("link", { name: "Opengrep" })).toBeInTheDocument();
    unmount();
    renderWithBoard(<ChecksSettings />, { snapshot: makeSnapshot({ hasOpengrep: true }) });
    expect(screen.getByText(/Opengrep is installed, so it also checks each project once a day/)).toBeInTheDocument();
  });

  it("only looks up extensions while this computer is checked", () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    renderWithBoard(<ChecksSettings />, { snapshot: makeSnapshot({ settings: makeSettings({ machine: false }) }) });
    expect(screen.getByRole("checkbox", { name: /Look up editor extensions/ })).toBeDisabled();
  });

  it("reports a failed save", async () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    vi.spyOn(api, "setSettings").mockRejectedValue("The settings could not be saved");
    const { user } = renderWithBoard(<ChecksSettings />);
    await user.click(screen.getByRole("checkbox", { name: "Notify me when something new needs action" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The settings could not be saved");
  });
});
