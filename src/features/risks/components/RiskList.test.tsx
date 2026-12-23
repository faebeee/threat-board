import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { type Risk } from "@/shared/api";
import { makeRisk, makeSettings, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { RiskList } from "./RiskList";

const secret = makeRisk();

const action = makeRisk({
  key: "a",
  id: "action:1",
  kind: "action",
  severity: "moderate",
  title: "actions/checkout@v4 is not pinned",
  fixable: true,
  url: "https://docs.example",
});

const script = makeRisk({ key: "s", kind: "script", severity: "note", title: "esbuild runs a script on install" });

const old = makeRisk({ key: "d", kind: "eol", title: "Node.js 16 no longer gets security fixes", dismissed: "Upgrade is planned" });

describe("RiskList", () => {
  const setup = (risks: Risk[] = [secret, action, script, old], query = "", releaseDates = true) => {
    const onOpen = vi.fn();
    const view = renderWithBoard(<RiskList risks={risks} query={query} showFolder={false} newKeys={new Set([secret.key])} onOpen={onOpen} />, {
      snapshot: makeSnapshot({ risks, settings: makeSettings({ releaseDates }) }),
    });
    return { ...view, onOpen };
  };

  it("counts each kind and lists what to review", () => {
    setup();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "To review 2",
      "Secrets 1",
      "Code 0",
      "Actions 1",
      "Pipeline 0",
      "Infrastructure 0",
      "New releases 0",
      "End of life 0",
      "Install scripts 1",
      "Dismissed 1",
    ]);
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("New")).toBeInTheDocument();
  });

  it("filters by kind and opens a risk", async () => {
    const { user, onOpen } = setup();
    await user.click(screen.getByRole("tab", { name: "Dismissed 1" }));
    expect(screen.getByText("Upgrade is planned")).toBeInTheDocument();
    await user.click(screen.getByText(old.title));
    expect(onOpen).toHaveBeenCalledWith(old.key);
  });

  it("says why new releases may be missing", async () => {
    const { user } = setup([], "", false);
    await user.click(screen.getByRole("tab", { name: "New releases 0" }));
    expect(screen.getByText("Release dates are turned off in Settings.")).toBeInTheDocument();
  });

  it("says when the search finds nothing", () => {
    setup(undefined, "zzz");
    expect(screen.getByText("Nothing matches your search.")).toBeInTheDocument();
  });
});
