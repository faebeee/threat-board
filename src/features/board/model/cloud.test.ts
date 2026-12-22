import { describe, expect, it } from "vitest";
import type { InstalledPackage } from "@/shared/api";
import { makePackage } from "@/test/fixtures";
import { BAND_WIDTH, buildCloud, cloudSummary, direction, dragTurn, findingLabel, hit, placeAt, see, SHELL, wobble, zoomBy } from "./cloud";
import { buildRings } from "./rings";
import { angleBetween } from "./sphere";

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
const installed = [
  pkg("lodash"),
  pkg("express"),
  pkg("qs", { direct: false, via: ["express"] }),
  pkg("side", { direct: false, via: ["express", "qs"] }),
  pkg("vitest", { dev: true }),
];
const lodash = makePackage({ key: "/work/shop|npm|lodash", name: "lodash", severity: "critical", tier: "act" });
const side = makePackage({ key: "/work/shop|npm|side", name: "side", severity: "high", direct: false });
const layout = buildRings({ installed, rows: [lodash, side], lit: () => true });
const length = (v: { x: number; y: number; z: number }) => Math.hypot(v.x, v.y, v.z);

describe("buildCloud", () => {
  it("puts every package on the shell of its depth, at the same spot every time", () => {
    const cloud = buildCloud(layout);
    // The vulnerable ones are drawn as findings, not as dots.
    expect(cloud.dots.map((d) => d.key).sort()).toEqual(["npm|express@1.0.0", "npm|qs@1.0.0", "npm|vitest@1.0.0"]);
    for (const d of cloud.dots) {
      expect(Math.abs(length(d.dir) - 1)).toBeLessThan(1e-9);
      expect(Math.abs(d.r - SHELL[d.ring])).toBeLessThanOrEqual(0.07);
    }
    expect(buildCloud(layout).dots).toEqual(cloud.dots);
    expect(direction("lodash")).not.toEqual(direction("express"));
  });

  it("winds the packages round the project once as a helix, from top to bottom", () => {
    const dirs = Array.from({ length: 800 }, (_, i) => direction(`npm|package-${i}@1.0.${i % 7}`));
    const TAU = 2 * Math.PI;
    for (const d of dirs) {
      // The higher a dot, the earlier in the turn: its angle follows its height, give or take the band's width.
      const off = Math.atan2(d.z, d.x) - (TAU * (1 - d.y)) / 2;
      expect(Math.abs(off - TAU * Math.round(off / TAU))).toBeLessThanOrEqual(BAND_WIDTH + 1e-9);
    }
    // It is filled along its whole length: evenly spread, each eighth gets 100.
    const parts = Array.from({ length: 8 }, () => 0);
    for (const d of dirs) parts[Math.min(7, Math.floor((1 - d.y) * 4))]++;
    expect(Math.min(...parts)).toBeGreaterThan(65);
  });

  it("spreads the findings apart and lays their chains out from the project towards them", () => {
    const { findings } = buildCloud(layout);
    expect(findings.map((f) => f.row.name).sort()).toEqual(["lodash", "side"]);
    expect(angleBetween(findings[0].dir, findings[1].dir)).toBeGreaterThan(1);
    const far = findings.find((f) => f.row.name === "side")!;
    expect(far.r).toBe(SHELL.deep);
    expect(far.nodes.map((n) => n.name)).toEqual(["express", "qs"]);
    expect(far.nodes[0].r).toBeCloseTo(SHELL.deep / 3);
    expect(far.nodes[1].r).toBeCloseTo((2 * SHELL.deep) / 3);
  });

  it("names a finding and how it gets in", () => {
    expect(findingLabel(side, ["express", "qs"])).toBe(`side ${side.installs[0].version}, high, pulled in by express › qs › side`);
    expect(findingLabel(lodash, [])).toMatch(/^lodash .*, critical, declared by the project$/);
  });

  it("sums the cloud up by depth, and says while the packages load", () => {
    expect(cloudSummary(layout)).toBe(
      "Direct: 2 packages, 1 vulnerable. Indirect: 1 package, 0 vulnerable. Deep: 1 package, 1 vulnerable. Development only: 1 package, 0 vulnerable",
    );
    expect(cloudSummary(buildRings({ installed: null, rows: [], lit: () => true }))).toMatch(/^Direct: loading, 0 vulnerable\./);
  });
});

describe("motion and projection", () => {
  it("breathes gently around the shell, and the same way at the same moment", () => {
    const dir = direction("lodash");
    for (let ms = 0; ms < 20_000; ms += 777) {
      const w = wobble(dir, 1, ms);
      expect(w).toBeGreaterThan(0.9);
      expect(w).toBeLessThan(1.1);
    }
    expect(wobble(dir, 1, 4000)).not.toBe(wobble(dir, 1, 5000));
    expect(length(placeAt(dir, 0.5, 1, 0))).toBeCloseTo(0.5 * wobble(dir, 1, 0));
  });

  it("draws nearer points larger, in perspective", () => {
    const stage = { cx: 100, cy: 100, radius: 50 };
    const cam = { yaw: 0, pitch: 0, zoom: 1 };
    const front = see({ x: 0.5, y: 0, z: 0.5 }, cam, stage);
    const back = see({ x: 0.5, y: 0, z: -0.5 }, cam, stage);
    expect(front.k).toBeGreaterThan(1);
    expect(back.k).toBeLessThan(1);
    expect(front.x - 100).toBeGreaterThan(back.x - 100);
    expect(see({ x: 0, y: 0, z: 0 }, cam, stage)).toEqual({ x: 100, y: 100, z: 0, k: 1 });
  });

  it("picks the finding under the pointer, the one in front when two overlap", () => {
    const targets = [
      { key: "back", x: 10, y: 10, r: 12, z: -0.5 },
      { key: "front", x: 14, y: 10, r: 12, z: 0.5 },
    ];
    expect(hit(targets, 12, 10)).toBe("front");
    expect(hit(targets, 0, 10)).toBe("back");
    expect(hit(targets, 60, 60)).toBeNull();
  });

  it("turns with a drag and zooms within limits", () => {
    const cam = { yaw: 0, pitch: 0, zoom: 1 };
    expect(dragTurn(cam, 100, 0).yaw).toBeCloseTo(0.8);
    expect(dragTurn(cam, 0, -10_000).pitch).toBe(1.2);
    expect(zoomBy(cam, 100).zoom).toBe(2.6);
    expect(zoomBy(cam, 0.01).zoom).toBe(0.7);
  });
});
