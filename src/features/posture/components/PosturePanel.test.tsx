import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeFolder, makePosture, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { PosturePanel } from "./PosturePanel";

describe("PosturePanel", () => {
  it("shows the posture of all projects", () => {
    renderWithBoard(<PosturePanel />);
    expect(screen.getByRole("heading", { name: "Security posture" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Exposure of all projects" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Posture by project" })).toBeNull();
  });

  it("compares the projects when there are several", () => {
    const docs = makeFolder({ id: "/work/docs", name: "docs" });
    const quiet = makePosture({
      exposure: {
        tiers: [{ tier: "act", targetDays: 7, open: 0, overdue: 0, oldest: 0, oldestName: "" }],
        exploited: [{ key: "k", folderId: docs.id, name: "a 1.0.0", since: NOW - 5 * 86_400 }],
        scored: 0,
      },
      surface: { dated: 0 },
      coverage: { packages: 10, checked: 9 },
    });
    const snapshot = makeSnapshot({
      folders: [makeFolder(), docs],
      posture: {
        all: makePosture(),
        projects: [
          { folderId: "/work/shop", ...makePosture() },
          { folderId: docs.id, ...quiet },
        ],
      },
    });
    renderWithBoard(<PosturePanel />, { snapshot });
    const rows = within(screen.getByRole("region", { name: "Posture by project" }))
      .getAllByRole("row")
      .slice(1);
    expect(rows.map((r) => Array.from(r.children, (c) => c.textContent))).toEqual([
      ["shop", "1 of 1", "—", "12%", "120", "2", "6.5 years", "100%"],
      ["docs", "—", "1, 5 days", "—", "120", "2", "—", "90%"],
    ]);
  });
});
