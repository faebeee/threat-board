import { describe, expect, it } from "vitest";
import { makeFolder, makePackage } from "@/test/fixtures";
import { angle, buildGlobe, facing, fibonacci, findingsLine, hash, rotate } from "./globe";

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe("hash", () => {
  it("is stable and spreads different texts", () => {
    expect(hash("next")).toBe(hash("next"));
    expect(hash("next")).not.toBe(hash("nest"));
    expect(hash("")).toBeGreaterThanOrEqual(0);
  });
});

describe("fibonacci", () => {
  it("gives unit vectors from top to bottom", () => {
    const points = fibonacci(50);
    expect(points).toHaveLength(50);
    for (const [x, y, z] of points) close(x * x + y * y + z * z, 1);
    expect(points[0][1]).toBeGreaterThan(points[49][1]);
  });
});

describe("rotate and facing", () => {
  it("keeps length and turns a vector to face the viewer", () => {
    const v = [0.6, 0.48, 0.64] as const;
    const { yaw, pitch } = facing(v);
    const turned = rotate(v, yaw, pitch);
    close(turned[0], 0);
    close(turned[1], 0);
    close(turned[2], 1);
  });

  it("measures angles between unit vectors", () => {
    close(angle([1, 0, 0], [0, 1, 0]), Math.PI / 2);
    close(angle([1, 0, 0], [1, 0, 0]), 0);
  });
});

describe("findingsLine", () => {
  it("counts by severity, most severe first", () => {
    const rows = [makePackage({ severity: "high" }), makePackage({ severity: "critical" }), makePackage({ severity: "high" })];
    expect(findingsLine(rows)).toBe("1 crit · 2 high");
    expect(findingsLine([])).toBe("no findings");
  });
});

describe("buildGlobe", () => {
  const shop = makeFolder({ id: "shop", name: "shop", packageCount: 300 });
  const docs = makeFolder({ id: "docs", name: "docs", packageCount: 100 });

  it("makes one continent per project, sized by its packages", () => {
    const globe = buildGlobe([shop, docs], [], 600);
    expect(globe.continents.map((c) => c.name)).toEqual(["shop", "docs"]);
    expect(globe.continents[0].radius).toBeGreaterThan(globe.continents[1].radius);
    const land = (id: string) => globe.dots.filter((d) => d.folderId === id).length;
    expect(land("shop")).toBeGreaterThan(land("docs"));
    expect(land("docs")).toBeGreaterThan(0);
  });

  it("lights one dot of its project per open finding, and links shared packages", () => {
    const rows = [
      makePackage({ folderId: "shop", name: "next", tier: "act", severity: "critical" }),
      makePackage({ folderId: "docs", name: "next", severity: "critical" }),
      makePackage({ folderId: "shop", name: "ws", severity: "high" }),
      makePackage({ folderId: "shop", name: "old", tier: "dismissed" }),
    ];
    const globe = buildGlobe([shop, docs], rows, 600);
    expect(globe.lit.map((l) => l.name).sort()).toEqual(["next", "next", "ws"]);
    expect(globe.lit.find((l) => l.folderId === "shop" && l.name === "next")?.act).toBe(true);
    for (const l of globe.lit) {
      const c = globe.continents.find((x) => x.folderId === l.folderId)!;
      expect(angle(l.v, c.centre)).toBeLessThan(c.radius);
    }
    expect(globe.arcs).toHaveLength(1);
    expect(globe.arcs[0].name).toBe("next");
    expect(globe.continents[0].findings).toBe("1 crit · 1 high");
  });

  it("puts every finding on a different dot, and is the same each time", () => {
    const rows = Array.from({ length: 12 }, (_, i) => makePackage({ folderId: "shop", name: `p${i}` }));
    const a = buildGlobe([shop], rows, 400);
    const b = buildGlobe([shop], rows, 400);
    expect(new Set(a.lit.map((l) => l.v)).size).toBe(12);
    expect(a.lit.map((l) => l.v)).toEqual(b.lit.map((l) => l.v));
  });

  it("works without projects", () => {
    const globe = buildGlobe([], [], 100);
    expect(globe.continents).toEqual([]);
    expect(globe.dots.every((d) => d.folderId === null)).toBe(true);
  });
});
