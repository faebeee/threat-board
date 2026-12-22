import { describe, expect, it } from "vitest";
import type { InstalledPackage } from "@/shared/api";
import { makePackage } from "@/test/fixtures";
import { buildPaths, dotGrid, DOTS_HIGH, DOTS_WIDE, packagesPerDot } from "./paths";
import { buildRings } from "./rings";

const chain = (name: string, o: Partial<InstalledPackage> = {}) => {
  const p: InstalledPackage = { ecosystem: "npm", name, version: "1.0.0", direct: false, dev: false, imported: false, via: [], ...o };
  const row = makePackage({ key: `/work/shop|npm|${name}`, name, direct: p.direct, dev: p.dev });
  return buildPaths(buildRings({ installed: [p], rows: [row], lit: () => true }).findings)[0];
};

describe("buildPaths", () => {
  it("puts each package of a chain in the column of its depth", () => {
    expect(chain("lodash", { direct: true })).toMatchObject({ ring: "direct", steps: [], lit: true });
    expect(chain("qs", { via: ["express"] })).toMatchObject({ ring: "indirect", steps: [{ name: "express", ring: "direct" }] });
    expect(chain("micromatch", { via: ["tailwindcss", "fast-glob"] })).toMatchObject({
      ring: "deep",
      steps: [
        { name: "tailwindcss", ring: "direct" },
        { name: "fast-glob", ring: "indirect" },
      ],
    });
  });

  it("shortens a long chain, and keeps a development-only one in its own column", () => {
    expect(chain("deep", { via: ["a", "b", "c", "d", "e"] }).steps).toEqual([
      { name: "a", ring: "direct" },
      { name: "b", ring: "indirect" },
      { name: "c +2", ring: "deep" },
    ]);
    expect(chain("postcss", { dev: true, via: ["vite"] })).toMatchObject({ ring: "dev", steps: [{ name: "vite", ring: "dev" }] });
    expect(chain("vitest", { dev: true }).steps).toEqual([]);
  });

  it("keeps the order, the score and the whole chain in words", () => {
    const row = chain("deep", { via: ["a", "b", "c", "d"] });
    expect(row.label).toMatch(/pulled in by a › b › c › d › deep$/);
    expect(row.score).toBe(Math.max(...row.row.advisories.map((a) => a.score ?? 0)));
    expect(buildPaths([])).toEqual([]);
  });
});

describe("dots", () => {
  it("stands for more packages per dot only when the largest depth would not fit", () => {
    const full = DOTS_WIDE * DOTS_HIGH;
    const counts = (deep: number) => ({ direct: 3, indirect: 0, deep, dev: 0 });
    expect(packagesPerDot(counts(0))).toBe(1);
    expect(packagesPerDot(counts(full))).toBe(1);
    expect(packagesPerDot(counts(full + 1))).toBe(2);
    expect(packagesPerDot(counts(full * 6))).toBe(10);
  });

  it("draws the vulnerable packages first, then the rest", () => {
    const { vulnerable, path, rows } = dotGrid(30, ["critical", "low"], 1);
    expect(vulnerable).toEqual([
      { x: 0.5, y: 0.5, level: "critical" },
      { x: 1.5, y: 0.5, level: "low" },
    ]);
    expect(path.match(/M/g)).toHaveLength(28);
    expect(path.startsWith("M2.5 0.5h0")).toBe(true);
    expect(rows).toBe(2);
    expect(dotGrid(30, [], 5).path.match(/M/g)).toHaveLength(6);
    expect(dotGrid(0, [], 1)).toEqual({ vulnerable: [], path: "", rows: 0 });
  });
});
