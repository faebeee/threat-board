import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { InstalledPackage } from "@/shared/api";
import { makePackage } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { buildRings } from "../model/rings";
import { DependencyCloud } from "./DependencyCloud";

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
const lodash = makePackage({ key: "/work/shop|npm|lodash", name: "lodash", severity: "critical", tier: "act" });
const qs = makePackage({ key: "/work/shop|npm|qs", name: "qs", severity: "moderate", direct: false });
const layout = buildRings({ installed: [pkg("lodash"), pkg("express"), pkg("qs", { direct: false, via: ["express"] })], rows: [lodash, qs], lit: () => true });

describe("DependencyCloud", () => {
  it("describes the cloud by depth and offers each finding as a button that opens it", async () => {
    const onOpen = vi.fn();
    const { user } = renderWithBoard(<DependencyCloud name="shop" layout={layout} onOpen={onOpen} />);
    const cloud = screen.getByRole("group", { name: /^Dependency helix of shop\. Direct: 2 packages, 1 vulnerable\. Indirect: 1 package, 1 vulnerable/ });
    const first = within(cloud).getByRole("button", { name: /^lodash .*, critical, declared by the project$/ });
    expect(within(cloud).getByRole("button", { name: /^qs .*, medium, pulled in by express › qs$/ })).toBeInTheDocument();
    expect(within(cloud).getAllByRole("button")).toHaveLength(2);
    // The findings come in the order they stand round the project.
    await user.tab();
    if (document.activeElement !== first) await user.tab();
    expect(first).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledWith(lodash.key);
  });

  it("draws a small picture for a card, read out as one image with nothing to press", () => {
    renderWithBoard(<DependencyCloud name="shop" layout={layout} compact label="Dependency helix of shop: 2 vulnerable packages" />);
    expect(screen.getByRole("img", { name: "Dependency helix of shop: 2 vulnerable packages" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("says while the installed packages load", () => {
    renderWithBoard(<DependencyCloud name="shop" layout={buildRings({ installed: null, rows: [], lit: () => true })} onOpen={() => {}} />);
    expect(screen.getByRole("group", { name: /Direct: loading/ })).toBeInTheDocument();
  });
});
