import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makePackage, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { FlatMap, type FlatMapProps } from "./FlatMap";

const shop = makeFolder();
const panel = makeFolder({ id: "/work/panel", name: "panel" });
const lodash = makePackage({ tier: "act", severity: "critical" });
const qs = makePackage({ folderId: panel.id, name: "qs", severity: "moderate", direct: false });
const sharedQs = makePackage({ name: "qs", severity: "moderate", direct: true });

function setup(props: Partial<FlatMapProps> = {}, packages = [lodash, qs]) {
  vi.spyOn(api, "inventory").mockResolvedValue([
    {
      folderId: shop.id,
      packages: [
        { ecosystem: "npm", name: "lodash", version: "4.17.15", direct: true, dev: false, imported: true, via: [] },
        { ecosystem: "npm", name: "react", version: "19.0.0", direct: true, dev: false, imported: true, via: [] },
      ],
    },
    {
      folderId: panel.id,
      packages: [
        { ecosystem: "npm", name: "qs", version: "6.0.0", direct: false, dev: false, imported: false, via: ["express"] },
        { ecosystem: "npm", name: "react", version: "19.0.0", direct: true, dev: false, imported: true, via: [] },
      ],
    },
  ]);
  const handlers = { onOpen: vi.fn(), onScope: vi.fn() };
  const r = renderWithBoard(<FlatMap scope={null} filter="vulnerable" newKeys={new Set()} {...handlers} {...props} />, {
    snapshot: makeSnapshot({ folders: [shop, panel], packages }),
  });
  return { ...r, ...handlers };
}

describe("FlatMap", () => {
  it("draws every project in one chart, each package once, and names the projects in the middle", async () => {
    setup();
    // react is in both projects: one package, not two.
    expect(
      await screen.findByRole("group", { name: /^Dependency rings of all projects\. Direct: 2 packages, 1 vulnerable\. Indirect: 1 package, 1 vulnerable/ }),
    ).toBeInTheDocument();
    const legend = screen.getByRole("list", { name: "Projects in the middle" });
    expect(within(legend).getByText(shop.name).closest("li")).toHaveTextContent(/1 crit/);
    expect(screen.getByRole("button", { name: /^qs .*medium, pulled in by express › qs, in panel$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^lodash .*declared by shop, in shop$/ })).toBeInTheDocument();
  });

  it("draws a package vulnerable in several projects once, with every project named", async () => {
    setup({}, [lodash, qs, sharedQs]);
    // shop declares it, so shop's chain is drawn first.
    expect(await screen.findAllByRole("button", { name: /^qs / })).toHaveLength(1);
    expect(screen.getByRole("button", { name: /^qs .*declared by shop, in shop, panel$/ })).toBeInTheDocument();
  });

  it("opens a finding and focuses on a project from its emblem", async () => {
    const { user, onOpen, onScope } = setup();
    await user.click(screen.getByRole("button", { name: /^lodash/ }));
    expect(onOpen).toHaveBeenCalledWith(lodash.key);
    await user.click(screen.getByRole("button", { name: /^panel: .*Focus on it$/ }));
    expect(onScope).toHaveBeenCalledWith(panel.id);
  });

  it("draws only the project in focus, and goes back to all of them", async () => {
    const { user, onScope } = setup({ scope: panel.id });
    expect(screen.getByRole("group", { name: /^Dependency rings of panel/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^shop: / })).toBeNull();
    const emblem = screen.getByRole("button", { name: /^panel: .*Show all projects$/ });
    expect(emblem).toHaveAttribute("aria-pressed", "true");
    await user.click(emblem);
    expect(onScope).toHaveBeenCalledWith(null);
    await user.click(screen.getByRole("button", { name: /All projects/ }));
    expect(onScope).toHaveBeenLastCalledWith(null);
  });
});
