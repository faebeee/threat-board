import { act, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, type Folder, type PackageRow } from "@/shared/api";
import { makeEndpoint, makeFolder, makePackage, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { openUrl } from "@/test/tauri";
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
  beforeEach(() => {
    vi.spyOn(api, "inventory").mockResolvedValue([]);
  });

  it("describes the globe for screen readers", () => {
    setup();
    expect(screen.getByLabelText(/^Exposure globe: 160 installed packages in 2 projects; 1 vulnerable package\./)).toBeInTheDocument();
  });

  it("shows a callout card for an urgent finding, which opens it", async () => {
    const { user, onOpen } = setup();
    const card = screen.getByRole("button", { name: /Exploited/ });
    expect(card).toHaveTextContent("4.17.15 → 4.17.21 · shop");
    await user.click(card);
    expect(onOpen).toHaveBeenCalledWith(exploited.key);
  });

  it("lists findings for the keyboard: focus shows the tooltip, Enter opens it", async () => {
    const { user, onOpen } = setup({ callouts: [] });
    const finding = screen.getByRole("button", { name: "lodash 4.17.15, critical, shop" });
    act(() => finding.focus());
    expect(screen.getByRole("tooltip")).toHaveTextContent("shop · direct · fix 4.17.21");
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledWith(exploited.key);
    act(() => finding.blur());
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.queryByRole("button", { name: /chalk/ })).toBeNull();
  });

  it("names a package vulnerable in two projects once, with both", () => {
    setup({ packages: [exploited, shared], callouts: [] });
    expect(screen.getByRole("button", { name: "lodash 4.17.15, critical, shop and panel" })).toBeInTheDocument();
    expect(screen.getByText("Shared vulnerable package")).toBeInTheDocument();
  });

  it("focuses on a project, and goes back to all of them", async () => {
    const { user, onScope } = setup();
    const shopButton = screen.getByRole("button", { name: "shop: 120 packages, 1 crit" });
    expect(shopButton).toHaveAttribute("aria-pressed", "false");
    await user.click(shopButton);
    expect(onScope).toHaveBeenCalledWith(shop.id);
    expect(screen.queryByRole("button", { name: "All projects" })).toBeNull();
  });

  it("focused on one project, holds only it and offers the way back", async () => {
    const { user, onScope } = setup({ scope: shop.id, packages: [exploited, shared] });
    expect(screen.getByLabelText(/^Exposure globe: 120 installed packages in shop; 1 vulnerable package/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "shop: 120 packages, 1 crit" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /^panel/ })).toBeNull();
    expect(screen.queryByText("Shared vulnerable package")).toBeNull();
    await user.click(screen.getByRole("button", { name: "All projects" }));
    expect(onScope).toHaveBeenLastCalledWith(null);
    await user.click(screen.getByRole("button", { name: /^shop:/ }));
    expect(onScope).toHaveBeenLastCalledWith(null);
  });

  it("shows this computer, but not as a project to focus on", () => {
    const tool = makePackage({ folderId: MACHINE_ID, key: `${MACHINE_ID}|npm|tool`, name: "tool", tier: "act", severity: "high" });
    renderWithBoard(<ExposureMap scope={null} busy={false} callouts={[]} filter="vulnerable" newKeys={new Set()} onOpen={vi.fn()} onScope={vi.fn()} />, {
      snapshot: makeSnapshot({
        folders: [shop, panel],
        packages: [exploited, tool],
        machine: { scanned: 1, tools: 12, extensions: 0, mcpServers: 0, credentials: 0 },
      }),
    });
    expect(screen.getByLabelText(/in 2 projects and this computer; 2 vulnerable packages/)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "This computer: 12 packages, 1 high" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^This computer/ })).toBeNull();
    expect(screen.getByRole("button", { name: "tool 4.17.15, high, This computer" })).toBeInTheDocument();
  });

  it("puts your endpoints round the globe, only the project's own when it is focused", async () => {
    const endpoints = [makeEndpoint(), makeEndpoint({ id: "https://panel.example/", name: "panel.example", folderId: panel.id })];
    const map = (scope: string | null) => (
      <ExposureMap scope={scope} busy={false} callouts={[]} filter="vulnerable" newKeys={new Set()} onOpen={vi.fn()} onScope={vi.fn()} />
    );
    const snapshot = makeSnapshot({ folders: [shop, panel], endpoints });
    const { user, unmount } = renderWithBoard(map(null), { snapshot });
    expect(screen.getByText("Your endpoint")).toBeInTheDocument();
    expect(screen.queryByText("Service")).toBeNull();
    expect(screen.getByRole("button", { name: /^panel\.example/ })).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "shop.example: Up · 120 ms, shop, open it" });
    act(() => button.focus());
    expect(screen.getByRole("tooltip")).toHaveTextContent("shop.exampleUp · 120 ms · shop · click to open it");
    await user.click(button);
    expect(openUrl).toHaveBeenCalledWith("https://shop.example/");
    unmount();
    renderWithBoard(map(shop.id), { snapshot });
    expect(screen.getByRole("button", { name: /^shop\.example/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^panel\.example/ })).toBeNull();
  });

  it("says when nothing needs action", () => {
    setup({ packages: [dismissed], callouts: [] });
    expect(screen.getByText(/Nothing needs action · all findings dismissed/)).toBeInTheDocument();
  });

  it("lights only the act-now or new findings when filtered", () => {
    const used = makePackage({ name: "cookie", severity: "low" });
    setup({ packages: [exploited, used], filter: "act" });
    expect(screen.getByRole("button", { name: /^lodash/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^cookie/ })).toBeNull();
  });

  it("says when nothing is new, and hides callouts it doesn't light", () => {
    setup({ filter: "new" });
    expect(screen.getByText("No new findings since you last looked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Exploited/ })).toBeNull();
  });
});
