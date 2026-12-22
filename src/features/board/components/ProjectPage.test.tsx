import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makePackage, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ProjectPage, type ProjectPageProps } from "./ProjectPage";

const shop = makeFolder({ lockfiles: [{ path: "package-lock.json", ecosystem: "npm", packageCount: 3, warning: null }] });
const panel = makeFolder({ id: "/work/panel", name: "panel" });
const lodash = makePackage({ tier: "act", severity: "critical", fix: "4.17.21" });
const qs = makePackage({ name: "qs", severity: "moderate", direct: false });

function setup(props: Partial<ProjectPageProps> = {}) {
  vi.spyOn(api, "inventory").mockResolvedValue([
    {
      folderId: shop.id,
      packages: [
        { ecosystem: "npm", name: "lodash", version: "4.17.15", direct: true, dev: false, imported: true, via: [] },
        { ecosystem: "npm", name: "express", version: "4.0.0", direct: true, dev: false, imported: true, via: [] },
        { ecosystem: "npm", name: "qs", version: "6.0.0", direct: false, dev: false, imported: false, via: ["express"] },
      ],
    },
  ]);
  vi.spyOn(api, "threatHistory").mockResolvedValue([
    { folderId: panel.id, points: [{ at: NOW - 3600, level: "guarded", why: "1 lower-risk finding open", act: 0, critical: 0, high: 0, moderate: 0, low: 1 }] },
    {
      folderId: shop.id,
      points: [{ at: NOW - 2 * 86_400, level: "elevated", why: "1 package needs action", act: 1, critical: 1, high: 0, moderate: 0, low: 0 }],
    },
  ]);
  vi.spyOn(api, "agentPrompt").mockResolvedValue({ text: "# Fix the security findings in shop", packages: 1, risks: 0 });
  const handlers = { onScope: vi.fn(), onBack: vi.fn(), onOpenBoard: vi.fn(), onSettings: vi.fn() };
  const r = renderWithBoard(<ProjectPage folder={shop} {...handlers} {...props} />, {
    snapshot: makeSnapshot({ folders: [shop, panel], packages: [lodash, qs, makePackage({ folderId: panel.id, name: "other" })] }),
  });
  return { ...r, ...handlers };
}

describe("ProjectPage", () => {
  it("shows the key posture numbers over the cloud, and scrolls to the full posture", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { user } = setup();
    const stage = screen.getByRole("region", { name: "Dependencies" });
    expect(within(stage).getByRole("list", { name: "Security posture" })).toHaveTextContent("12%Exploit chance");
    await user.click(within(stage).getByRole("button", { name: "Details" }));
    expect(scroll).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
    expect(screen.getByRole("region", { name: "Security posture of shop" })).toBeInTheDocument();
    // jsdom has no scrolling; leave it as it was.
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it("offers a prompt that asks a coding agent to fix the project", async () => {
    setup();
    expect(await screen.findByLabelText("Prompt for shop")).toHaveTextContent("# Fix the security findings in shop");
    expect(screen.getByRole("button", { name: "Copy prompt" })).toBeEnabled();
  });

  it("draws the project's open findings over time as a line under the cloud", async () => {
    setup();
    const stage = screen.getByRole("region", { name: "Dependencies" });
    expect(
      await within(stage).findByRole("img", { name: "Open findings of shop over the last 30 days: 1 at the start, 1 now, at most 1." }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Threat level over time" })).not.toBeInTheDocument();
  });

  it("shows the project, its lockfiles and only its own findings", async () => {
    setup();
    expect(screen.getByRole("heading", { level: 2, name: shop.name })).toBeInTheDocument();
    expect(screen.getByText("package-lock.json")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Findings" });
    expect(
      within(list)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([expect.stringContaining("lodash"), "Copy fix", expect.stringContaining("qs")]);
    expect(await within(list).findByText("express")).toBeInTheDocument();
  });

  it("names the worst open finding and counts the vulnerable packages in each lockfile", () => {
    setup();
    expect(screen.getByText("Worst open finding: critical")).toBeInTheDocument();
    expect(screen.getByText(/npm · 3 packages · 2 vulnerable/)).toBeInTheDocument();
  });

  it("draws the cloud once the installed packages arrive", async () => {
    setup();
    const rings = screen.getByRole("group", { name: /Dependency helix/ });
    expect(rings).toHaveAccessibleName(/Direct: loading/);
    expect(await screen.findByRole("group", { name: /Direct: 2 packages, 1 vulnerable/ })).toBeInTheDocument();
  });

  it("opens a finding's details from the cloud and from the list", async () => {
    const { user } = setup();
    await user.click(within(screen.getByRole("group", { name: /Dependency helix/ })).getByRole("button", { name: /^lodash/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("lodash");
    await user.keyboard("{Escape}");
    await user.click(within(screen.getByRole("list", { name: "Findings" })).getByRole("button", { name: /qs/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("qs");
  });

  it("switches the stage to the paths, opens a finding from them, and keeps the choice", async () => {
    localStorage.removeItem("project-stage");
    const { user, unmount } = setup();
    const views = screen.getByRole("group", { name: "Show dependencies as" });
    expect(within(views).getByRole("button", { name: "Helix" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(views).getByRole("button", { name: "Paths" }));
    expect(screen.queryByRole("group", { name: /Dependency helix/ })).not.toBeInTheDocument();
    const paths = await screen.findByRole("list", { name: "Paths to 2 findings" });
    await user.click(within(paths).getByRole("button", { name: /^qs/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("qs");
    unmount();
    setup();
    expect(screen.getByRole("list", { name: "Paths to 2 findings" })).toBeInTheDocument();
    localStorage.removeItem("project-stage");
  });

  it("leads from the helix to the paths", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "See how they get in" }));
    expect(screen.getByRole("list", { name: "Paths to 2 findings" })).toBeInTheDocument();
    localStorage.removeItem("project-stage");
  });

  it("dims what the filter does not light", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Act now" }));
    const list = screen.getByRole("list", { name: "Findings" });
    expect(within(list).getByRole("button", { name: /qs/ })).toHaveAttribute("data-dim");
    expect(within(list).getByRole("button", { name: /^CRIT.*lodash/ })).not.toHaveAttribute("data-dim");
  });

  it("goes back, to settings and to the board, and shows the folder", async () => {
    const reveal = vi.spyOn(api, "reveal").mockResolvedValue();
    const { user, onBack, onSettings, onOpenBoard } = setup();
    await user.click(screen.getByRole("button", { name: "Overview" }));
    expect(onBack).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Project settings" }));
    expect(onSettings).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /critical, open on the board/ }));
    expect(onOpenBoard).toHaveBeenCalledWith("critical");
    await user.click(screen.getByRole("button", { name: "Show in Finder" }));
    expect(reveal).toHaveBeenCalledWith(shop.id, "");
  });

  it("draws the threat level and open findings over the cloud, on one surface with the findings beside them", () => {
    setup();
    const stage = screen.getByRole("region", { name: "Dependencies" });
    expect(within(stage).getByText("Threat level · shop")).toBeInTheDocument();
    expect(within(stage).getByRole("list", { name: "Open findings: 2 packages" })).toBeInTheDocument();
    expect(within(stage).getByRole("group", { name: /Dependency helix/ })).toBeInTheDocument();
    const side = screen.getByRole("complementary", { name: "Findings in shop" });
    expect(within(side).getByRole("list", { name: "Findings" })).toBeInTheDocument();
    expect(within(side).getByRole("group", { name: "Intel about shop" })).toBeInTheDocument();
  });

  it("asks which project to show when none is in view", async () => {
    const { user, onScope } = setup({ folder: null });
    await user.click(screen.getByRole("button", { name: panel.name }));
    expect(onScope).toHaveBeenCalledWith(panel.id);
  });
});
