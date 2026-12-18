import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeSettings } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { SummarySettings } from "@/features/settings";

describe("SummarySettings", () => {
  it("offers the local Ollama models when Apple Intelligence is unavailable", async () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({
      appleProblem: "Apple Intelligence is turned off",
      ollamaRunning: true,
      ollama: ["llama3.2:3b", "gemma4:12b"],
    });
    const setSettings = vi.spyOn(api, "setSettings").mockResolvedValue();
    const settings = makeSettings();
    const { user } = renderWithBoard(<SummarySettings settings={settings} />);
    expect(await screen.findByText("Apple Intelligence: Apple Intelligence is turned off. Ollama: 2 local models.")).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Ollama model" }), "gemma4:12b");
    expect(setSettings).toHaveBeenCalledWith({ ...settings, summaryModel: "gemma4:12b" });
    const time = screen.getByLabelText("Briefings end at");
    expect(time).toHaveValue("06:00");
    fireEvent.change(time, { target: { value: "07:30" } });
    expect(setSettings).toHaveBeenLastCalledWith({ ...settings, briefingMinute: 450 });
    const calls = setSettings.mock.calls.length;
    fireEvent.change(time, { target: { value: "" } });
    expect(setSettings).toHaveBeenCalledTimes(calls);
  });

  it("hides the model choice when Apple Intelligence writes it", async () => {
    vi.spyOn(api, "summaryModels").mockResolvedValue({ appleProblem: null, ollamaRunning: false, ollama: [] });
    renderWithBoard(<SummarySettings settings={makeSettings({ summaryProvider: "apple" })} />);
    expect(await screen.findByText("Apple Intelligence: ready. Ollama: not running.")).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Ollama model" })).toBeNull();
  });
});
