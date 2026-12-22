import { act, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Summary } from "@/shared/api";
import { makeFolder, makeNews, makePackage, makeService, makeSettings, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { openUrl } from "@/test/tauri";
import { SituationRoom, type SituationRoomProps } from "./SituationRoom";

const shop = makeFolder();
const panel = makeFolder({ id: "/work/panel", name: "panel" });
const exploited = makePackage({ tier: "act", severity: "critical", exploited: true });
const django = makePackage({ key: "/work/panel|PyPI|django", folderId: panel.id, ecosystem: "PyPI", name: "django", severity: "high" });
const summary: Summary = {
  at: NOW - 120,
  headline: "Two updates today",
  points: [{ text: "Update django in panel.", link: "package:/work/panel|PyPI|django" }],
  model: "Apple Intelligence",
  briefing: "2026-12-18",
};

function setup(props: Partial<SituationRoomProps> = {}, snapshot = {}) {
  const handlers = { onOpenBoard: vi.fn(), onOpenBriefings: vi.fn(), onOpenProject: vi.fn() };
  const r = renderWithBoard(<SituationRoom busy={false} {...handlers} {...props} />, {
    snapshot: makeSnapshot({
      folders: [shop, panel],
      packages: [exploited, django],
      summary,
      news: [makeNews({ title: "lodash prototype pollution exploited", mentions: [{ label: "lodash", finding: true, folders: [shop.id] }] })],
      ...snapshot,
    }),
  });
  return { ...r, ...handlers };
}

describe("SituationRoom", () => {
  it("draws the globe of every project with the threat level and open findings over it", async () => {
    const { user, onOpenBoard } = setup();
    const stage = screen.getByRole("region", { name: "Exposure" });
    expect(within(stage).getByLabelText(/^Exposure globe: .* in 2 projects; 2 vulnerable packages/)).toBeInTheDocument();
    expect(within(stage).getByText("SEVERE")).toBeInTheDocument();
    const counts = within(stage).getByRole("list", { name: "Open findings: 2 packages" });
    expect(
      within(counts)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["1Critical", "1High", "0Medium", "0Low"]);
    await user.click(within(counts).getByRole("button", { name: "1 high, open on the board" }));
    expect(onOpenBoard).toHaveBeenCalledWith("high");
    expect(within(stage).getByRole("list", { name: "Security posture" })).toHaveTextContent("1Past target");
    expect(within(stage).queryByRole("button", { name: "Details" })).toBeNull();
  });

  it("puts the watched services round the globe", async () => {
    const watched = [makeService(), makeService({ id: "npm", name: "npm", status: "major", summary: "Partial System Outage", affected: ["Installs"] })];
    const { user } = setup({}, { services: { watched, suggestions: [] } });
    const list = screen.getByRole("list", { name: "On the globe" });
    expect(within(list).getByRole("button", { name: "GitHub: All Systems Operational, open its status page" })).toBeInTheDocument();
    const npm = within(list).getByRole("button", { name: "npm: Partial System Outage, open its status page" });
    act(() => npm.focus());
    expect(screen.getByRole("tooltip")).toHaveTextContent("npmPartial System Outage · click for its status pageAffected: Installs");
    await user.click(npm);
    expect(openUrl).toHaveBeenCalledWith("https://www.githubstatus.com");
  });

  it("lights only what the filter asks for", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Act now" }));
    expect(screen.getByLabelText(/^Exposure globe: .*; 1 vulnerable package/)).toBeInTheDocument();
  });

  it("focuses the globe on a project and offers to open it", async () => {
    const { user, onOpenProject } = setup();
    await user.click(within(screen.getByRole("list", { name: "On the globe" })).getByRole("button", { name: /^panel:/ }));
    await user.click(screen.getByRole("button", { name: "Open panel" }));
    expect(onOpenProject).toHaveBeenCalledWith(panel.id);
  });

  it("streams the reports about your code, grouped by urgency, and opens one", async () => {
    const { user, onOpenBoard } = setup();
    const intel = screen.getByRole("complementary", { name: "Live intel" });
    expect(within(intel).getByText("1 report about your code")).toBeInTheDocument();
    const report = within(intel).getByRole("button", { name: /lodash prototype pollution exploited/ });
    expect(report.closest("[role=group]")).toHaveAccessibleName(/./);
    await user.click(report);
    expect(await screen.findByRole("dialog")).toHaveTextContent("lodash prototype pollution exploited");
    await user.click(within(intel).getByRole("button", { name: "Open stream" }));
    expect(onOpenBoard).toHaveBeenCalledWith();
  });

  it("says when no report concerns your code", () => {
    setup({}, { news: [] });
    expect(screen.getByText(/No report concerns your code right now/)).toBeInTheDocument();
  });

  it("closes the stage with the daily summary, and leaves it out when summaries are off", async () => {
    const { user, unmount } = setup();
    const band = screen.getByRole("region", { name: "Daily summary" });
    expect(band.closest(".room-summary")).not.toBeNull();
    expect(within(band).getByText("Two updates today")).toBeInTheDocument();
    await user.click(within(band).getByRole("button", { name: "Open: Update django in panel." }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("django");
    unmount();
    setup({}, { settings: makeSettings({ summaryProvider: "off" }) });
    expect(screen.queryByRole("region", { name: "Daily summary" })).not.toBeInTheDocument();
  });
});
