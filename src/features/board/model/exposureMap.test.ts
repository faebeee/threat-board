import { describe, expect, it } from "vitest";
import { makeFolder, makePackage } from "@/test/fixtures";
import { MACHINE_ID } from "@/shared/lib/folders";
import { buildMap, findingsLine, hash, hubOffset, litBy, MAP_SIZE, mapProjects, meanAngle, polar, RINGS, seeded, urgencyRank } from "./exposureMap";

const shop = makeFolder({ packageCount: 1200 });
const panel = makeFolder({ id: "/work/panel", name: "panel", packageCount: 300 });
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe("exposure map helpers", () => {
  it("hashes text stably", () => {
    expect(hash("lodash")).toBe(hash("lodash"));
    expect(hash("lodash")).not.toBe(hash("lodas"));
  });

  it("gives the same numbers for the same seed, between 0 and 1", () => {
    const a = seeded(7);
    const b = seeded(7);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect(first.every((x) => x >= 0 && x < 1)).toBe(true);
  });

  it("finds points by direction and distance", () => {
    const p = polar({ x: 10, y: 10 }, 90, 5);
    near(p.x, 10);
    near(p.y, 15);
  });

  it("averages directions across 0°, and turns aside when they cancel out", () => {
    near(meanAngle([350, 10]), 0);
    near(meanAngle([-135, 135]), 180);
    expect(meanAngle([0, 180])).toBe(90);
  });

  it("summarises findings by severity", () => {
    expect(findingsLine([makePackage({ severity: "critical" }), makePackage({ severity: "moderate" }), makePackage({ severity: "moderate" })])).toBe(
      "1 crit · 2 med",
    );
    expect(findingsLine([])).toBe("no findings");
  });

  it("ranks act-now findings first, then by severity", () => {
    expect(urgencyRank(makePackage({ tier: "act", severity: "low" }))).toBeLessThan(urgencyRank(makePackage({ severity: "critical" })));
    expect(urgencyRank(makePackage({ severity: "critical" }))).toBeLessThan(urgencyRank(makePackage({ severity: "high" })));
  });
});

describe("litBy", () => {
  it("lights every finding, the act-now ones, or the new ones", () => {
    const act = makePackage({ name: "next", tier: "act" });
    const used = makePackage({ name: "cookie" });
    const keep = (filter: "vulnerable" | "act" | "new") => [act, used].filter(litBy(filter, new Set([used.key]))).map((r) => r.name);
    expect(keep("vulnerable")).toEqual(["next", "cookie"]);
    expect(keep("act")).toEqual(["next"]);
    expect(keep("new")).toEqual(["cookie"]);
  });
});

describe("mapProjects", () => {
  const machine = { scanned: 1, tools: 9, extensions: 2, mcpServers: 0, credentials: 0 };

  it("adds this computer after the projects when it has tools", () => {
    const shop = makeFolder();
    expect(mapProjects([shop], machine, true)).toEqual([shop, { id: MACHINE_ID, name: "This computer", packageCount: 9 }]);
  });

  it("leaves it out when it is not checked, not checked yet, or has no tools", () => {
    const folders = [makeFolder()];
    expect(mapProjects(folders, machine, false)).toBe(folders);
    expect(mapProjects(folders, { ...machine, scanned: 0 }, true)).toBe(folders);
    expect(mapProjects(folders, { ...machine, tools: 0 }, true)).toBe(folders);
  });
});

describe("buildMap", () => {
  it("puts the projects round the centre, bigger hubs for more packages", () => {
    const map = buildMap([shop, panel], []);
    expect(map.centre).toEqual({ x: MAP_SIZE.width / 2, y: MAP_SIZE.height / 2 });
    const [a, b] = map.hubs;
    expect(Math.abs(a.x - map.centre.x)).toBeCloseTo(80 * map.stretch);
    expect(a.angle).not.toBe(b.angle);
    expect(a.r).toBeGreaterThan(b.r);
    expect(a).toMatchObject({ name: "shop", findings: "no findings", worst: null });
  });

  it("keeps lit dots apart", () => {
    const rows = ["a", "b", "c", "d", "e", "f"].map((name) => makePackage({ name }));
    const { findings } = buildMap([shop], rows);
    for (const f of findings) for (const g of findings) if (f !== g) expect(Math.hypot(f.x - g.x, f.y - g.y)).toBeGreaterThanOrEqual(30);
  });

  it("fills a wider card, spreading out sideways", () => {
    const map = buildMap([shop], [], { width: 1000 });
    expect(map.centre.x).toBe(500);
    expect(map.stretch).toBeGreaterThan(1);
    expect(buildMap([shop], []).stretch).toBeCloseTo(1.456);
    expect(map.dots.every((d) => d.x < 994)).toBe(true);
  });

  it("spreads the projects out and marks the map crowded past four", () => {
    expect(hubOffset(2)).toBe(80);
    expect(hubOffset(4)).toBe(80);
    expect(hubOffset(6)).toBe(96);
    expect(hubOffset(20)).toBe(RINGS.core);
    const many = Array.from({ length: 9 }, (_, i) => makeFolder({ id: `/p${i}`, name: `p${i}`, packageCount: 2000 }));
    const map = buildMap(many, []);
    expect(map.crowded).toBe(true);
    expect(map.hubs.every((h) => h.r <= 18)).toBe(true);
    expect(buildMap([shop], []).crowded).toBe(false);
  });

  it("puts a single project in the middle", () => {
    const map = buildMap([shop], []);
    expect(map.hubs[0]).toMatchObject({ x: map.centre.x, y: map.centre.y });
  });

  it("leaves room for callouts on the right", () => {
    expect(buildMap([shop], [], { free: 513 }).centre.x).toBeLessThan(MAP_SIZE.width / 2);
  });

  it("fans each project's packages out beyond the core ring, inside the map, the same every time", () => {
    const map = buildMap([shop, panel], [], { maxDots: 200 });
    expect(map.dots.filter((d) => d.folderId === shop.id).length).toBeGreaterThan(map.dots.filter((d) => d.folderId === panel.id).length);
    for (const d of map.dots) {
      expect(Math.hypot(d.x - map.centre.x, d.y - map.centre.y)).toBeGreaterThan(RINGS.core);
      expect(d.x).toBeGreaterThan(0);
      expect(d.y).toBeLessThan(MAP_SIZE.height);
    }
    expect(buildMap([shop, panel], [], { maxDots: 200 }).dots).toEqual(map.dots);
  });

  it("lights a dot per open finding, deeper for indirect ones, and skips dismissed ones", () => {
    const direct = makePackage({ name: "next", severity: "critical", tier: "act" });
    const indirect = makePackage({ name: "cookie", severity: "low", direct: false });
    const map = buildMap([shop], [direct, indirect, makePackage({ name: "chalk", tier: "dismissed" })]);
    expect(map.findings.map((f) => f.name)).toEqual(["next", "cookie"]);
    const dist = (name: string) => {
      const f = map.findings.find((x) => x.name === name)!;
      return Math.hypot(f.x - map.centre.x, f.y - map.centre.y);
    };
    expect(dist("next")).toBeLessThan(dist("cookie"));
    expect(map.findings[0]).toMatchObject({ act: true, severity: "critical", keys: [direct.key] });
    expect(map.hubs[0]).toMatchObject({ findings: "1 crit · 1 low", worst: "critical" });
  });

  it("draws a package vulnerable in two projects as one dot between them", () => {
    const a = makePackage({ name: "next", severity: "high" });
    const b = makePackage({ folderId: panel.id, name: "next", severity: "critical", tier: "act" });
    const map = buildMap([shop, panel], [a, b]);
    expect(map.findings).toHaveLength(1);
    expect(map.findings[0]).toMatchObject({ keys: [b.key, a.key], folderIds: [shop.id, panel.id], severity: "critical", act: true });
  });

  it("lights only the findings the filter keeps, and still counts all of them on the hub", () => {
    const act = makePackage({ name: "next", severity: "critical", tier: "act" });
    const used = makePackage({ name: "cookie", severity: "low" });
    const map = buildMap([shop], [act, used], { lit: (r) => r.tier === "act" });
    expect(map.findings.map((f) => f.name)).toEqual(["next"]);
    expect(map.hubs[0].findings).toBe("1 crit · 1 low");
  });
});
