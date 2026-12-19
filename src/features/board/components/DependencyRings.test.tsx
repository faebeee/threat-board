import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { InstalledPackage } from "@/shared/api";
import { makePackage } from "@/test/fixtures";
import { buildCluster, buildRings } from "../model/rings";
import { DependencyRings } from "./DependencyRings";

const pkg = (name: string, o: Partial<InstalledPackage> = {}): InstalledPackage => ({
  ecosystem: "npm",
  name,
  version: "1.0.0",
  direct: false,
  dev: false,
  imported: false,
  via: [],
  ...o,
});
const installed = [
  pkg("tailwindcss", { direct: true }),
  pkg("fast-glob", { via: ["tailwindcss"] }),
  pkg("micromatch", { via: ["tailwindcss", "fast-glob"] }),
  pkg("next", { direct: true }),
];
const micromatch = makePackage({ name: "micromatch", severity: "moderate", direct: false, installs: [{ version: "4.0.5", lockfile: "package-lock.json" }] });
const next = makePackage({ name: "next", tier: "act", severity: "critical" });

function setup(rows = [micromatch, next], installedPackages: InstalledPackage[] | null = installed) {
  const onOpen = vi.fn();
  render(<DependencyRings name="acme-web" layout={buildRings({ installed: installedPackages, rows, lit: () => true })} onOpen={onOpen} />);
  return { onOpen, user: userEvent.setup() };
}

describe("DependencyRings", () => {
  it("names the project and counts each ring", () => {
    setup();
    expect(screen.getByRole("group", { name: /Dependency rings of acme-web/ })).toHaveAccessibleName(
      /Direct: 2 packages, 1 vulnerable\. Indirect: 1 package, 0 vulnerable\. Deep: 1 package, 1 vulnerable/,
    );
  });

  it("says how each finding gets into the project, and opens it", async () => {
    const { user, onOpen } = setup();
    const finding = screen.getByRole("button", { name: /^micromatch 4\.0\.5, (medium|moderate), pulled in by tailwindcss › fast-glob › micromatch/i });
    await user.click(finding);
    expect(onOpen).toHaveBeenCalledWith(micromatch.key);
    expect(screen.getByRole("button", { name: /^next .*declared by the project/ })).toBeInTheDocument();
  });

  it("opens a finding from the keyboard", async () => {
    const { user, onOpen } = setup([next]);
    await user.tab();
    expect(screen.getByRole("button", { name: /^next/ })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledWith(next.key);
  });

  it("says the rings are loading until the installed packages are known", () => {
    setup([next], null);
    expect(screen.getByRole("group")).toHaveAccessibleName(/Direct: loading, 1 vulnerable/);
  });

  it("draws a cluster whose emblems focus on their project, from the keyboard too, but not this computer", async () => {
    const onProject = vi.fn();
    const layout = buildCluster({
      projects: [
        { id: "a", name: "acme-web", installed, rows: [next] },
        { id: "m", name: "This computer", machine: true, installed: [], rows: [] },
      ],
      lit: () => true,
    });
    render(<DependencyRings name="all projects" layout={layout} onOpen={vi.fn()} onProject={onProject} selected="a" describe={() => "4 packages"} />);
    const emblem = screen.getByRole("button", { name: "acme-web: 4 packages" });
    expect(emblem).toHaveAttribute("aria-pressed", "true");
    emblem.focus();
    await userEvent.keyboard("{Enter}");
    expect(onProject).toHaveBeenCalledWith("a");
    expect(screen.getByRole("img", { name: "This computer: 4 packages" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^next .*declared by acme-web, in acme-web$/ })).toBeInTheDocument();
  });
});
