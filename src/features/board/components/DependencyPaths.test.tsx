import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { InstalledPackage } from "@/shared/api";
import { makePackage } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { buildRings, byUrgency } from "../model/rings";
import { DependencyPaths } from "./DependencyPaths";

const pkg = (name: string, o: Partial<InstalledPackage> = {}): InstalledPackage => ({
  ecosystem: "npm",
  name,
  version: "1.0.0",
  direct: true,
  dev: false,
  imported: true,
  via: [],
  ...o,
});
const lodash = makePackage({ key: "/work/shop|npm|lodash", name: "lodash", severity: "critical", tier: "act", fix: "4.17.21", reason: "Exploited in attacks" });
const qs = makePackage({ key: "/work/shop|npm|qs", name: "qs", severity: "moderate", tier: "indirect", direct: false, fix: null });
const postcss = makePackage({ key: "/work/shop|npm|postcss", name: "postcss", severity: "low", tier: "dev", direct: false, dev: true });
const installed = [pkg("lodash"), pkg("express"), pkg("qs", { direct: false, via: ["express"] }), pkg("postcss", { direct: false, dev: true, via: ["vite"] })];

function setup(input: Partial<Parameters<typeof buildRings>[0]> = {}) {
  const layout = buildRings({ installed, rows: [lodash, qs, postcss], lit: () => true, ...input });
  const onOpen = vi.fn();
  const findings = [...layout.findings].sort(byUrgency);
  return { onOpen, ...renderWithBoard(<DependencyPaths name="shop" layout={layout} findings={findings} newKeys={new Set([qs.key])} onOpen={onOpen} />) };
}

describe("DependencyPaths", () => {
  it("counts the packages at each depth", () => {
    setup();
    const depths = within(screen.getByRole("list", { name: "Packages by depth" })).getAllByRole("listitem");
    expect(depths.map((d) => d.textContent)).toEqual(["Direct21 vulnerable", "Indirect11 vulnerable", "Deep0", "Development only11 vulnerable"]);
  });

  it("lists the findings most urgent first, each with how it gets in, and opens the one chosen", async () => {
    const { user, onOpen } = setup();
    const rows = within(screen.getByRole("list", { name: "Paths to 3 findings" })).getAllByRole("button");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveAccessibleName(/^lodash .*, critical, declared by the project, fixed in 4\.17\.21$/);
    expect(rows[0]).toHaveTextContent("Act now Exploited in attacks");
    expect(rows[1]).toHaveAccessibleName(/^qs .*, pulled in by express › qs, new$/);
    expect(within(rows[1]).getByText("express")).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent("vite ›postcss");
    await user.tab();
    expect(rows[0]).toHaveFocus();
    await user.click(rows[1]);
    expect(onOpen).toHaveBeenCalledWith(qs.key);
  });

  it("dims what the filter does not light", () => {
    setup({ lit: (r) => r.tier === "act" });
    expect(screen.getByRole("button", { name: /^qs/ })).toHaveAttribute("data-dim");
    expect(screen.getByRole("button", { name: /^lodash/ })).not.toHaveAttribute("data-dim");
  });

  it("says when there is nothing to trace, and while the packages load", () => {
    setup({ installed: null, rows: [] });
    expect(screen.getByText("Nothing to trace: no open finding in shop.")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Packages by depth" })).toHaveTextContent("Direct…");
  });

  it("says what a dot stands for when a depth has too many packages for one each", () => {
    setup({ installed: Array.from({ length: 900 }, (_, i) => pkg(`p${i}`)), rows: [] });
    expect(screen.getByText("One dot is 2 packages; a vulnerable one has its own.")).toBeInTheDocument();
  });
});
