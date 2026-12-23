import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, useSnapshot } from "@/shared/api";
import { makeAttackPath, makeFolder, makePackage, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ProjectsView, type ProjectsViewProps } from "./ProjectsView";
import { useBoardView } from "../hooks/useBoardView";

const shop = makeFolder();
const docs = makeFolder({ id: "/work/docs", name: "docs" });
const lodash = makePackage({ folderId: docs.id, tier: "act", severity: "critical" });

/** The view built the way the overview builds it. */
function Harness(props: Omit<ProjectsViewProps, "view" | "switcher">) {
  const view = useBoardView(useSnapshot(), null);
  return <ProjectsView {...props} view={view} switcher={<span>switch</span>} />;
}

function setup() {
  vi.spyOn(api, "trends").mockResolvedValue([]);
  const handlers = { onSheet: vi.fn(), onOpenBoard: vi.fn() };
  const r = renderWithBoard(<Harness {...handlers} />, {
    snapshot: makeSnapshot({ folders: [shop, docs], packages: [lodash], attackPaths: [makeAttackPath()] }),
  });
  return { ...r, ...handlers };
}

describe("ProjectsView", () => {
  it("shows the situation, a card per project and the switch", () => {
    setup();
    expect(screen.getByText("Open findings · 1 package in 2 projects")).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText("switch")).toBeInTheDocument();
  });

  it("opens the finding behind a step of an attack path", async () => {
    const { user, onSheet } = setup();
    await user.click(screen.getByRole("button", { name: "The container runs as root" }));
    expect(onSheet).toHaveBeenCalledWith({ kind: "risk", key: "/work/shop|risk|infra:docker-root" });
  });

  it("opens a counter's findings on the board and a finding's fix in a sheet", async () => {
    const { user, onOpenBoard, onSheet } = setup();
    await user.click(screen.getByRole("button", { name: /Critical/ }));
    expect(onOpenBoard).toHaveBeenCalledWith("critical");
    await user.click(within(screen.getAllByRole("article")[0]).getByRole("button", { name: "Copy fix" }));
    expect(onSheet).not.toHaveBeenCalled();
  });
});
