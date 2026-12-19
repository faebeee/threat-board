import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makeNews, makePackage, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { Overview } from "./Overview";

const shop = makeFolder();
const exploited = makePackage({ tier: "act", severity: "critical", exploited: true });
const django = makePackage({ name: "django", severity: "high" });

function setup() {
  const onOpenBoard = vi.fn();
  const r = renderWithBoard(<Overview busy={false} onOpenBoard={onOpenBoard} />, {
    snapshot: makeSnapshot({
      folders: [shop],
      packages: [exploited, django],
      news: [makeNews({ title: "lodash prototype pollution exploited", mentions: [{ label: "lodash", finding: true, folders: [shop.id] }] })],
    }),
  });
  return { ...r, onOpenBoard };
}

describe("Overview, map", () => {
  beforeEach(() => localStorage.setItem("overview-mode", "map"));

  it("shows the threat level and opens the board filtered by a counter", async () => {
    const { user, onOpenBoard } = setup();
    expect(screen.getAllByRole("status").some((s) => /severe/i.test(s.textContent ?? ""))).toBe(true);
    await user.click(screen.getByRole("button", { name: /Critical/ }));
    expect(onOpenBoard).toHaveBeenCalledWith("critical");
  });

  it("lists what to act on first and opens its details", async () => {
    const { user } = setup();
    const actNow = screen.getByRole("table");
    expect(within(actNow).getAllByRole("row")).toHaveLength(3);
    await user.click(within(actNow).getByRole("row", { name: /^lodash/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("lodash");
  });

  it("brings the map to a project and opens its detail, while the rest stays on all projects", async () => {
    const panel = makeFolder({ id: "/work/panel", name: "panel" });
    const onOpenProject = vi.fn();
    const { user } = renderWithBoard(<Overview busy={false} onOpenBoard={vi.fn()} onOpenProject={onOpenProject} />, {
      snapshot: makeSnapshot({ folders: [shop, panel], packages: [exploited, django] }),
    });
    const globe = screen.getByLabelText(/^Exposure globe/);
    expect(screen.queryByRole("button", { name: /^Open (shop|panel)$/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^panel/, pressed: false }));
    expect(screen.getByLabelText(/^Exposure globe/)).toBe(globe);
    expect(screen.getByText("all projects")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Open panel" }));
    expect(onOpenProject).toHaveBeenCalledWith(panel.id);
  });

  it("shows the intel that concerns the code, and opens the stream", async () => {
    const { user, onOpenBoard } = setup();
    expect(screen.getByText("lodash prototype pollution exploited")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open stream" }));
    expect(onOpenBoard).toHaveBeenCalledWith();
  });

  it("lays the map flat and remembers it", async () => {
    const { user, unmount } = setup();
    await user.click(screen.getByRole("button", { name: "Flat" }));
    expect(screen.queryByLabelText(/^Exposure globe/)).toBeNull();
    expect(screen.getByRole("group", { name: /^Dependency rings of all projects/ })).toBeInTheDocument();
    unmount();
    setup();
    expect(screen.getByRole("button", { name: "Flat" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Globe" }));
    expect(screen.getByLabelText(/^Exposure globe/)).toBeInTheDocument();
  });

  it("filters the map's lit dots", async () => {
    const { user } = setup();
    expect(screen.getByRole("button", { name: /^django/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Act now" }));
    expect(screen.getByRole("button", { name: "Act now" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /^django/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^lodash.*critical/ })).toBeInTheDocument();
  });
});

describe("Overview, projects", () => {
  const docs = makeFolder({ id: "/work/docs", name: "docs" });
  const shared = makePackage({ folderId: docs.id, tier: "act", severity: "critical", exploited: true });

  function projects(props: { onOpenProject?: (id: string) => void; onAddProject?: () => void } = {}) {
    vi.spyOn(api, "trends").mockResolvedValue([{ folderId: shop.id, counts: [1, 1, 1, 1, 1, 1, 1, 2] }]);
    const onOpenBoard = vi.fn();
    const r = renderWithBoard(<Overview busy={false} onOpenBoard={onOpenBoard} {...props} />, {
      snapshot: makeSnapshot({ folders: [shop, docs], packages: [exploited, django, shared] }),
    });
    return { ...r, onOpenBoard };
  }

  it("starts with a card per project and the fixes they share", async () => {
    projects();
    const cards = screen.getAllByRole("article");
    expect(cards.map((c) => within(c).getByRole("heading", { level: 3 }).textContent)).toEqual([shop.name, docs.name]);
    expect(within(cards[0]).getByText("2 open")).toBeInTheDocument();
    expect(await within(cards[0]).findByText("+1 this week")).toBeInTheDocument();
    const grid = screen.getByRole("table");
    expect(within(grid).getByRole("rowheader", { name: /lodash/ })).toHaveTextContent("4.17.21 fixes 2 projects");
    expect(screen.queryByLabelText(/^Exposure globe/)).toBeNull();
  });

  it("opens a project, links another, and filters the projects", async () => {
    const onOpenProject = vi.fn();
    const onAddProject = vi.fn();
    const { user } = projects({ onOpenProject, onAddProject });
    await user.click(screen.getByRole("button", { name: `Open ${docs.name}` }));
    expect(onOpenProject).toHaveBeenCalledWith(docs.id);
    await user.click(screen.getByRole("button", { name: /Add a project/ }));
    expect(onAddProject).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "All clear 0" }));
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("Every project has something open.")).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Sort" }), "Name");
    expect(screen.getByText("Name first")).toBeInTheDocument();
  });

  it("switches to the map and remembers it", async () => {
    const { user, unmount } = projects();
    await user.click(screen.getByRole("button", { name: "Map" }));
    expect(screen.getByLabelText(/^Exposure globe/)).toBeInTheDocument();
    unmount();
    projects();
    expect(screen.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true");
  });
});
