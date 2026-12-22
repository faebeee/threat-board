import { describe, expect, it } from "vitest";
import type { InstalledPackage } from "@/shared/api";
import { makePackage } from "@/test/fixtures";
import { arcPath, BAND, buildCluster, buildRings, byUrgency, clusterSpots, CORE_RADIUS, polar, RING_RADIUS, ringOf, round, worstSeverity } from "./rings";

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
  pkg("next", { direct: true }),
  pkg("tailwindcss", { direct: true }),
  pkg("vite", { direct: true, dev: true }),
  pkg("fast-glob", { via: ["tailwindcss"] }),
  pkg("micromatch", { via: ["tailwindcss", "fast-glob"] }),
  pkg("postcss", { dev: true, via: ["vite"] }),
  pkg("braces", { via: ["tailwindcss", "fast-glob", "micromatch"] }),
];
const next = makePackage({ name: "next", tier: "act", severity: "critical" });
const micromatch = makePackage({ name: "micromatch", severity: "moderate", direct: false });
const all = () => true;
const distance = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);

describe("ringOf", () => {
  it("puts development-only packages outside, then sorts by depth", () => {
    expect(ringOf({ direct: true, dev: true, via: [] })).toBe("dev");
    expect(ringOf({ direct: true, dev: false, via: [] })).toBe("direct");
    expect(ringOf({ direct: false, dev: false, via: ["a"] })).toBe("indirect");
    expect(ringOf({ direct: false, dev: false, via: ["a", "b"] })).toBe("deep");
  });

  it("counts a package with no known chain as indirect", () => {
    expect(ringOf({ direct: false, dev: false, via: [] })).toBe("indirect");
  });
});

describe("buildRings", () => {
  it("counts every package on its ring and the findings on theirs", () => {
    const rings = buildRings({ installed, rows: [next, micromatch], lit: all });
    expect(rings.counts).toEqual({ direct: 2, indirect: 1, deep: 2, dev: 2 });
    expect(rings.vulnerable).toEqual({ direct: 1, indirect: 0, deep: 1, dev: 0 });
  });

  it("draws a dot for every package that is not a finding, inside its ring's band", () => {
    const rings = buildRings({ installed, rows: [next, micromatch], lit: all });
    expect(rings.dots).toHaveLength(5);
    for (const dot of rings.dots) expect(Math.abs(distance(dot) - RING_RADIUS[dot.ring])).toBeLessThanOrEqual(BAND);
  });

  it("places a finding on its ring with the chain that pulls it in", () => {
    const rings = buildRings({ installed, rows: [micromatch], lit: all });
    const [f] = rings.findings;
    expect(f.ring).toBe("deep");
    expect(distance(f)).toBeCloseTo(RING_RADIUS.deep);
    expect(f.via).toEqual(["tailwindcss", "fast-glob"]);
    expect(f.nodes.map((n) => [n.name, n.ring])).toEqual([
      ["tailwindcss", "direct"],
      ["fast-glob", "indirect"],
    ]);
    expect(distance(f.nodes[1])).toBeCloseTo(RING_RADIUS.indirect);
  });

  it("draws only the ends of a long chain", () => {
    const deep = pkg("x", { via: ["a", "b", "c", "d"] });
    const [f] = buildRings({ installed: [deep], rows: [makePackage({ name: "x", direct: false })], lit: all }).findings;
    expect(f.nodes.map((n) => n.name)).toEqual(["a", "d"]);
    expect(f.skipped).toBe(2);
  });

  it("falls back on the finding's own flags while the installed packages load", () => {
    const rings = buildRings({ installed: null, rows: [next, makePackage({ name: "qs", direct: false, dev: true })], lit: all });
    expect(rings.counts).toBeNull();
    expect(rings.dots).toEqual([]);
    expect(rings.findings.map((f) => f.ring).sort()).toEqual(["dev", "direct"]);
  });

  it("uses the version closest to the project when several are installed", () => {
    const two = [pkg("qs", { version: "6.0.0", via: ["a", "b"] }), pkg("qs", { version: "6.1.0", direct: true })];
    const [f] = buildRings({ installed: two, rows: [makePackage({ name: "qs" })], lit: all }).findings;
    expect(f.ring).toBe("direct");
    expect(f.via).toEqual([]);
  });

  it("marks what the filter lights", () => {
    const rings = buildRings({ installed, rows: [next, micromatch], lit: (r) => r.tier === "act" });
    expect(rings.findings.filter((f) => f.lit).map((f) => f.row.name)).toEqual(["next"]);
  });

  it("keeps findings apart so their labels do not overlap", () => {
    const rows = ["a", "b", "c", "d", "e", "f"].map((name) => makePackage({ name }));
    const angles = buildRings({ installed: [], rows, lit: all })
      .findings.map((f) => f.angle)
      .sort((a, b) => a - b);
    const gaps = angles.map((a, i) => (i === 0 ? a + Math.PI * 2 - angles[angles.length - 1] : a - angles[i - 1]));
    expect(Math.min(...gaps)).toBeGreaterThan(0.3);
  });

  it("is the same every time", () => {
    const a = buildRings({ installed, rows: [next], lit: all });
    const b = buildRings({ installed: [...installed].reverse(), rows: [next], lit: all });
    expect(a.findings[0].angle).toBe(b.findings[0].angle);
    expect(a.dots.map((d) => d.key).sort()).toEqual(b.dots.map((d) => d.key).sort());
  });

  it("leaves dots out evenly when there are too many to draw", () => {
    const many = Array.from({ length: 300 }, (_, i) => pkg(`p${i}`, { via: ["a"] })).concat(
      Array.from({ length: 100 }, (_, i) => pkg(`d${i}`, { direct: true })),
    );
    const rings = buildRings({ installed: many, rows: [], lit: all, maxDots: 100 });
    expect(rings.dots.filter((d) => d.ring === "indirect")).toHaveLength(75);
    expect(rings.dots.filter((d) => d.ring === "direct")).toHaveLength(25);
    expect(rings.counts?.indirect).toBe(300);
  });

  it("keeps the dots it does draw all the way round the project", () => {
    const many = Array.from({ length: 1200 }, (_, i) => pkg(`p${i}`, { via: ["a"] }));
    const { dots } = buildRings({ installed: many, rows: [], lit: all, maxDots: 300 });
    const quarters = [0, 0, 0, 0];
    for (const d of dots) quarters[(d.x < 0 ? 1 : 0) + (d.y < 0 ? 2 : 0)]++;
    // Evenly spread, each quarter gets 75.
    expect(Math.min(...quarters)).toBeGreaterThan(45);
  });
});

describe("worstSeverity", () => {
  it("finds the worst, whatever the order, and nothing without findings", () => {
    expect(worstSeverity([micromatch, next])).toBe("critical");
    expect(worstSeverity([micromatch])).toBe("moderate");
    expect(worstSeverity([])).toBeUndefined();
  });
});

describe("byUrgency", () => {
  it("puts lit findings first, then act-now, then by severity", () => {
    const rings = buildRings({ installed, rows: [micromatch, makePackage({ name: "qs", severity: "critical" }), next], lit: (r) => r.name !== "qs" });
    expect([...rings.findings].sort(byUrgency).map((f) => f.row.name)).toEqual(["next", "micromatch", "qs"]);
  });
});

describe("geometry", () => {
  it("measures angles clockwise from the top", () => {
    expect(polar(1, 0)).toEqual({ x: 0, y: -1 });
    expect(polar(1, Math.PI / 2).x).toBeCloseTo(1);
  });

  it("draws an arc between two angles", () => {
    expect(arcPath(1, 0, Math.PI / 2)).toBe("M 0 -1 A 1 1 0 0 1 1 0");
  });

  it("rounds coordinates to four places", () => {
    expect(round(0.123456)).toBe(0.1235);
  });
});

describe("clusterSpots", () => {
  it("puts one project in the middle at full size", () => {
    expect(clusterSpots(1)).toEqual([{ x: 0, y: 0, r: CORE_RADIUS }]);
  });

  it("stands a few projects in a circle and packs many in a disc, never overlapping or reaching the direct ring", () => {
    for (const n of [2, 4, 7, 8, 20, 40]) {
      const spots = clusterSpots(n);
      expect(spots).toHaveLength(n);
      for (const [i, a] of spots.entries()) {
        expect(distance(a) + a.r).toBeLessThan(RING_RADIUS.direct - BAND);
        for (const b of spots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r - 1e-9);
      }
    }
  });
});

describe("buildCluster", () => {
  const shop = { id: "shop", name: "acme-web", installed, rows: [next, micromatch] };
  const nextInPanel = makePackage({ folderId: "panel", name: "next", tier: "indirect", severity: "critical", direct: false });
  const panel = { id: "panel", name: "billing-api", installed: [pkg("next", { via: ["remix"] }), pkg("tailwindcss", { direct: true })], rows: [nextInPanel] };

  it("places the projects, colours each by its worst lit finding, and draws one dot per package", () => {
    const rings = buildCluster({ projects: [shop, panel], lit: all });
    expect(rings.projects.map((p) => [p.id, p.monogram, p.level])).toEqual([
      ["shop", "AW", "critical"],
      ["panel", "BA", "critical"],
    ]);
    // tailwindcss is in both, once.
    expect(rings.dots.filter((d) => d.key.startsWith("npm|tailwindcss@"))).toHaveLength(1);
    expect(rings.counts?.direct).toBe(2);
  });

  it("draws a package vulnerable in several projects once, from the project where it sits shallowest", () => {
    const rings = buildCluster({ projects: [panel, shop], lit: all });
    const found = rings.findings.filter((f) => f.row.name === "next");
    expect(found).toHaveLength(1);
    expect(found[0].folderIds).toEqual(["shop", "panel"]);
    expect(found[0].ring).toBe("direct");
    expect(found[0].row).toBe(next);
    expect(found[0].origins).toEqual([rings.projects[1], rings.projects[0]].map(({ x, y }) => ({ x, y })));
  });

  it("lights a shared finding when any of its projects' rows is lit, and waits for every inventory", () => {
    const rings = buildCluster({ projects: [shop, { ...panel, installed: null }], lit: (r) => r === nextInPanel });
    expect(rings.findings.find((f) => f.row.name === "next")?.lit).toBe(true);
    expect(rings.counts).toBeNull();
  });
});
