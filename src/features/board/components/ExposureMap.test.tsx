import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Folder, PackageRow } from "@/shared/api";
import { makeFolder, makePackage, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { MACHINE_ID } from "@/shared/lib/folders";
import { ExposureMap } from "./ExposureMap";
import type { MapFilter } from "../model/exposureMap";

const shop = makeFolder();
const panel = makeFolder({ id: "/work/panel", name: "panel", packageCount: 40 });
const exploited = makePackage({ tier: "act", severity: "critical", exploited: true });
const shared = makePackage({ folderId: panel.id, name: "lodash", tier: "act", severity: "critical" });
const dismissed = makePackage({ name: "chalk", tier: "dismissed" });

interface Setup {
  folders?: Folder[];
  packages?: PackageRow[];
  callouts?: PackageRow[];
  scope?: string | null;
  filter?: MapFilter;
  newKeys?: Set<string>;
}

function setup({
  folders = [shop, panel],
  packages = [exploited, dismissed],
  callouts = [exploited],
  scope = null,
  filter = "vulnerable",
  newKeys = new Set(),
}: Setup = {}) {
  const onOpen = vi.fn();
  const onScope = vi.fn();
  const r = renderWithBoard(
    <ExposureMap scope={scope} busy={false} callouts={callouts} filter={filter} newKeys={newKeys} onOpen={onOpen} onScope={onScope} />,
    {
      snapshot: makeSnapshot({ folders, packages }),
    },
  );
  return { ...r, onOpen, onScope };
}

describe("ExposureMap", () => {
  it("describes the map for screen readers", () => {
    setup();
    expect(screen.getByRole("group", { name: "Exposure map: 160 installed packages in 2 projects; 1 vulnerable package" })).toBeInTheDocument();
  });

  it("shows a callout card for an urgent finding, which opens it", async () => {
    const { user, onOpen } = setup();
    const card = screen.getByRole("button", { name: /Exploited/ });
    expect(card).toHaveTextContent("4.17.15 → 4.17.21 · shop");
    await user.click(card);
    expect(onOpen).toHaveBeenCalledWith(exploited.key);
  });

  it("opens a finding from its dot, with the mouse or the keyboard, and shows a tooltip on focus", async () => {
    const { user, onOpen } = setup({ callouts: [] });
    const dot = screen.getByRole("button", { name: "lodash 4.17.15, critical, shop" });
    await user.click(dot);
    expect(onOpen).toHaveBeenCalledWith(exploited.key);
    dot.focus();
    expect(screen.getByRole("tooltip")).toHaveTextContent("shop · direct · fix 4.17.21");
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: /chalk/ })).toBeNull();
  });

  it("highlights a finding's links and projects while it is pointed at", () => {
    setup({ packages: [exploited, shared], callouts: [] });
    const map = screen.getByRole("group", { name: /Exposure map/ });
    expect(map).not.toHaveAttribute("data-focus");
    fireEvent.pointerEnter(screen.getByRole("button", { name: /^lodash/ }));
    expect(map).toHaveAttribute("data-focus");
    expect(screen.getByRole("button", { name: /^shop:/ })).toHaveAttribute("data-on");
    expect(screen.getByRole("button", { name: /^panel:/ })).toHaveAttribute("data-on");
    expect(map.querySelectorAll(".map-link[data-on]")).toHaveLength(2);
    fireEvent.pointerLeave(screen.getByRole("button", { name: /^lodash/ }));
    expect(map).not.toHaveAttribute("data-focus");
  });

  it("keeps shared lines for the pointer and counts the projects instead when there are many projects", () => {
    const more = ["a", "b", "c"].map((n) => makeFolder({ id: `/work/${n}`, name: n }));
    const moderate = Array.from({ length: 14 }, (_, i) => makePackage({ name: `m${i}`, severity: "moderate" }));
    setup({ folders: [shop, panel, ...more], packages: [exploited, shared, ...moderate], callouts: [] });
    const map = screen.getByRole("group", { name: /Exposure map/ });
    expect(map).toHaveAttribute("data-crowded");
    expect(screen.getByRole("button", { name: /^lodash/ })).toHaveTextContent("lodash ×2");
    // Past 14 findings only what needs action gets a name; a moderate finding shows its name on hover.
    expect(screen.getByRole("button", { name: /^m0 / })).not.toHaveTextContent("m0");
  });

  it("shows every line and label with a few projects", () => {
    setup({ packages: [exploited, shared], callouts: [] });
    expect(screen.getByRole("group", { name: /Exposure map/ })).not.toHaveAttribute("data-crowded");
    expect(screen.getByRole("button", { name: /^lodash/ })).toHaveTextContent(/^lodash$/);
  });

  it("draws a package vulnerable in two projects as one dot naming both", () => {
    setup({ packages: [exploited, shared], callouts: [] });
    expect(screen.getByRole("button", { name: "lodash 4.17.15, critical, shop and panel" })).toBeInTheDocument();
    expect(screen.getByText("Shared vulnerable package")).toBeInTheDocument();
  });

  it("shows only a project when its hub is chosen", async () => {
    const { user, onScope } = setup({ scope: shop.id });
    const hub = screen.getByRole("button", { name: "shop: 120 packages, 1 crit" });
    expect(hub).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "panel: 40 packages, no findings" })).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: /^panel/ }));
    expect(onScope).toHaveBeenCalledWith(panel.id);
  });

  it("draws this computer as a hub that stays lit and is not a project to choose", () => {
    const tool = makePackage({ folderId: MACHINE_ID, key: `${MACHINE_ID}|npm|tool`, name: "tool", tier: "act", severity: "high" });
    renderWithBoard(<ExposureMap scope={shop.id} busy={false} callouts={[]} filter="vulnerable" newKeys={new Set()} onOpen={vi.fn()} onScope={vi.fn()} />, {
      snapshot: makeSnapshot({
        folders: [shop, panel],
        packages: [exploited, tool],
        machine: { scanned: 1, tools: 12, extensions: 0, mcpServers: 0, credentials: 0 },
      }),
    });
    expect(screen.getByRole("group", { name: /in 2 projects and this computer; 2 vulnerable packages/ })).toBeInTheDocument();
    const hub = screen.getByRole("img", { name: "This computer: 12 tools, 1 high" });
    expect(hub).not.toHaveAttribute("data-dim");
    expect(screen.queryByRole("button", { name: /^This computer/ })).toBeNull();
    expect(screen.getByRole("button", { name: "tool 4.17.15, high, This computer" })).not.toHaveAttribute("data-dim");
  });

  it("zooms, pans by dragging, and resets the view", async () => {
    const { user } = setup();
    const reset = screen.getByRole("button", { name: "Reset the view" });
    expect(reset).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(reset).toBeEnabled();
    await user.click(reset);
    expect(reset).toBeDisabled();
    const map = screen.getByRole("group", { name: /Exposure map/ });
    fireEvent.pointerDown(map, { clientX: 10, clientY: 10 });
    fireEvent.pointerMove(map, { clientX: 40, clientY: 10 });
    fireEvent.pointerUp(map);
    expect(reset).toBeEnabled();
  });

  it("says when nothing needs action", () => {
    setup({ packages: [dismissed], callouts: [] });
    expect(screen.getByText(/Nothing needs action · all findings dismissed/)).toBeInTheDocument();
  });

  it("lights only the act-now or new findings when filtered, and hides callouts it doesn't light", () => {
    const used = makePackage({ name: "cookie", severity: "low" });
    setup({ packages: [exploited, used], filter: "act" });
    expect(screen.getByRole("button", { name: /^lodash/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^cookie/ })).toBeNull();
  });

  it("says when nothing is new", () => {
    setup({ filter: "new" });
    expect(screen.getByText("No new findings since you last looked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Exploited/ })).toBeNull();
  });
});
