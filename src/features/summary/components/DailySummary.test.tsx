import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type Summary } from "@/shared/api";
import { makeSettings, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { DailySummary } from "./DailySummary";

const summary: Summary = {
  at: NOW - 120,
  headline: "Two updates today",
  points: [
    { text: "Update django in panel.", link: "package:/work/panel|PyPI|django" },
    { text: "1 more package needs action.", link: "more:" },
  ],
  model: "Apple Intelligence",
  briefing: "2026-12-18",
};

describe("DailySummary", () => {
  it("shows the briefing with links to what it is about", async () => {
    const onOpen = vi.fn();
    const { user } = renderWithBoard(<DailySummary onOpen={onOpen} />, { snapshot: makeSnapshot({ summary }) });
    expect(screen.getByText("Written on this computer by Apple Intelligence, 2 minutes ago")).toBeInTheDocument();
    expect(screen.getByText("Two updates today")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Open:/ })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Open: Update django in panel." }));
    expect(onOpen).toHaveBeenCalledWith("package:/work/panel|PyPI|django");
  });

  it("remembers when it is collapsed", async () => {
    const { user, unmount } = renderWithBoard(<DailySummary onOpen={() => {}} />, { snapshot: makeSnapshot({ summary }) });
    await user.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("listitem")).toBeNull();
    expect(screen.getByText("Two updates today")).toHaveClass("clip");
    unmount();
    renderWithBoard(<DailySummary onOpen={() => {}} />, { snapshot: makeSnapshot({ summary }) });
    expect(screen.getByRole("button", { name: "Show" })).toHaveAttribute("aria-expanded", "false");
  });

  it("writes a summary on request, and says while it writes", async () => {
    const write = vi.spyOn(api, "writeSummary").mockResolvedValue();
    const { user, rerenderWith } = renderWithBoard(<DailySummary onOpen={() => {}} />);
    expect(screen.getByText("The first one covers the 24 hours up to 06:00, and is written once your projects were checked after that.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Write now" }));
    expect(write).toHaveBeenCalled();
    rerenderWith(makeSnapshot({ writingSummary: true }));
    expect(screen.getByRole("status")).toHaveTextContent("Writing on this computer");
    expect(screen.getByRole("button", { name: "Write now" })).toBeDisabled();
  });

  it("shows why it could not be written, and nothing when turned off", () => {
    renderWithBoard(<DailySummary onOpen={() => {}} />, { snapshot: makeSnapshot({ summaryError: "No local model is available" }) });
    expect(screen.getByText("The summary could not be written. No local model is available.")).toBeInTheDocument();
  });

  it("renders nothing when turned off", () => {
    const { container } = renderWithBoard(<DailySummary onOpen={() => {}} />, {
      snapshot: makeSnapshot({ settings: makeSettings({ summaryProvider: "off" }) }),
    });
    expect(container).toBeEmptyDOMElement();
  });

  it("opens the briefing it belongs to", async () => {
    const onBriefings = vi.fn();
    const { user } = renderWithBoard(<DailySummary onOpen={vi.fn()} onBriefings={onBriefings} />, { snapshot: makeSnapshot({ summary }) });
    await user.click(screen.getByRole("button", { name: "Open the briefing" }));
    expect(onBriefings).toHaveBeenCalled();
  });
});
