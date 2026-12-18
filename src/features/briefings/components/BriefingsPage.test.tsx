import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeBriefing, makeBriefingMeta, makePackage, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { BriefingsPage } from "./BriefingsPage";

const older = makeBriefing({ id: "2026-12-17", headline: "A quiet day: nothing new about your projects.", sections: [] });

describe("BriefingsPage", () => {
  it("shows the newest briefing, switches to another and opens a package from it", async () => {
    vi.spyOn(api, "briefings").mockResolvedValue([makeBriefingMeta(), makeBriefingMeta({ id: older.id, to: older.to - 86_400, headline: older.headline })]);
    vi.spyOn(api, "briefing").mockImplementation((id) => Promise.resolve(id === older.id ? older : makeBriefing()));
    const { user } = renderWithBoard(<BriefingsPage />, { snapshot: makeSnapshot({ packages: [makePackage()] }) });
    const view = await screen.findByRole("region", { name: "New or more urgent" });
    await user.click(within(view).getByRole("button", { name: "Open lodash 4.17.15" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /A quiet day/ }));
    expect(await screen.findByText("Nothing happened in these 24 hours.")).toBeInTheDocument();
  });

  it("explains the period before the first briefing, and writes one on request", async () => {
    vi.spyOn(api, "briefings").mockResolvedValue([]);
    const write = vi.spyOn(api, "writeSummary").mockResolvedValue();
    const { user } = renderWithBoard(<BriefingsPage />);
    expect(await screen.findByText("No briefing yet")).toBeInTheDocument();
    expect(screen.getByText(/covers 24 hours up to 06:00/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Write the latest again" }));
    expect(write).toHaveBeenCalled();
  });

  it("says when the model failed, and that the app's wording is shown", async () => {
    vi.spyOn(api, "briefings").mockResolvedValue([]);
    renderWithBoard(<BriefingsPage />, { snapshot: makeSnapshot({ summaryError: "Ollama is not running" }) });
    expect(await screen.findByText(/The model could not word the briefing.*Ollama is not running\./)).toBeInTheDocument();
  });
});
