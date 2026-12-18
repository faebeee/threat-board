import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type Snapshot } from "@/shared/api";
import { makeAdvisory, makeChanges, makeFolder, makeImage, makePackage, makeRisk, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { Board } from "./Board";

const shop = makeFolder();

const panel = makeFolder({ id: "/work/panel", name: "panel" });

const exploited = makePackage({ tier: "act", exploited: true, severity: "critical" });

const django = makePackage({
  folderId: panel.id,
  ecosystem: "PyPI",
  name: "django",
  severity: "high",
  installs: [{ version: "3.2.1", lockfile: "requirements.txt" }],
});

function setup(o: Partial<Snapshot> = {}, folder: typeof shop | null = null) {
  vi.spyOn(api, "fixPlan").mockResolvedValue({ title: "Update", command: "npm install lodash@4.17.21", steps: [], tests: null, blocked: null });
  const snapshot = makeSnapshot({
    folders: [shop, panel],
    packages: [exploited, django],
    risks: [makeRisk()],
    images: [makeImage()],
    advisories: [makeAdvisory()],
    changes: makeChanges({ since: NOW - 3600, new: [{ key: django.key, risk: false, folderId: panel.id, title: "django 3.2.1", detail: "", rank: 2 }] }),
    summary: {
      at: NOW,
      headline: "",
      points: [{ text: "Update django.", link: `package:${django.key}` }],
      model: "Apple Intelligence",
      briefing: "2026-12-18",
    },
    ...o,
  });
  return renderWithBoard(<Board folder={folder} intelQuery="" onIntelQuery={() => {}} />, { snapshot });
}

describe("Board", () => {
  it("sums up the threat, counts and top action", () => {
    setup();
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent("SEVERE");
    const counters = screen.getByRole("group", { name: "Open findings by severity" });
    expect(within(counters).getByRole("button", { name: "Critical 1" })).toBeInTheDocument();
    expect(within(counters).getByRole("button", { name: "High 1" })).toBeInTheDocument();
    expect(screen.getByText("Update lodash to 4.17.21")).toBeInTheDocument();
    expect(screen.getByText("New")).toBeInTheDocument();
  });

  it("opens filtered to a severity chosen on the overview", () => {
    const snapshot = makeSnapshot({ folders: [makeFolder()], packages: [makePackage({ severity: "high" }), makePackage({ name: "ws", severity: "low" })] });
    renderWithBoard(<Board folder={null} intelQuery="" onIntelQuery={() => {}} initialSeverity="high" />, { snapshot });
    expect(screen.getByRole("button", { name: "High 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("rowheader", { name: /ws/ })).toBeNull();
  });

  it("filters the table with a severity counter", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "High 1" }));
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "High only" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "High 1" }));
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });

  it("opens a package from the table and from the summary", async () => {
    const { user } = setup();
    const row = screen.getByRole("rowheader", { name: /django/ }).closest("tr")!;
    await user.click(row);
    expect(screen.getByRole("dialog", { name: "django" })).toBeInTheDocument();
    expect(row).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open: Update django." }));
    expect(screen.getByRole("dialog", { name: "django" })).toBeInTheDocument();
  });

  it("switches to risks and containers, and opens their details", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("tab", { name: "Other risks 1" }));
    await user.click(screen.getByText("Stripe live key in .env"));
    expect(screen.getByRole("dialog", { name: "Stripe live key in .env" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("tab", { name: "Containers 1" }));
    await user.click(screen.getByText("node:16-alpine"));
    expect(screen.getByRole("dialog", { name: "node:16-alpine" })).toBeInTheDocument();
  });

  it("opens what changed, and a finding from there", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Show changes" }));
    await user.click(screen.getByRole("button", { name: "django 3.2.1" }));
    expect(screen.getByRole("dialog", { name: "django" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "What changed" })).toBeNull();
  });

  it("opens a report from the intel stream", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: /Command Injection in lodash/ }));
    expect(screen.getByRole("dialog", { name: "Command Injection in lodash" })).toBeInTheDocument();
  });

  it("narrows everything to one project", () => {
    setup({}, panel);
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.queryByRole("columnheader", { name: "Project" })).toBeNull();
    expect(screen.getByText("Update django to 4.17.21")).toBeInTheDocument();
  });
});
