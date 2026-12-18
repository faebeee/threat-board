import { describe, expect, it } from "vitest";
import { makeFolder, makePackage } from "@/test/fixtures";
import { drawGlobe, hitLabel, hitLit, project, sphereBox, withAlpha, type Frame, type Palette } from "./drawGlobe";
import { buildGlobe } from "./globe";

/** A canvas context that records what is drawn and measures text by length. */
function fakeContext() {
  const calls: string[] = [];
  const gradient = { addColorStop: () => {} };
  const ctx = new Proxy(
    { measureText: (t: string) => ({ width: t.length * 6 }), createRadialGradient: () => gradient, createConicGradient: () => gradient },
    {
      get(target, prop: string) {
        if (prop in target) return target[prop as keyof typeof target];
        return (...args: unknown[]) => void calls.push(`${prop}(${args.length})`);
      },
      set: () => true,
    },
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const palette: Palette = {
  accent: "#45e6d2",
  text: "#e8f3f1",
  text2: "#a7bab7",
  muted: "#7f9592",
  severity: { critical: "#ff6161", high: "#ff9f45", moderate: "#f4cf4e", low: "#7cc4ff", unknown: "#7f9592" },
};
const frame = (o: Partial<Frame> = {}): Frame => ({
  width: 800,
  height: 600,
  yaw: 0,
  pitch: 0,
  zoom: 1,
  time: 1,
  scope: null,
  active: null,
  busy: false,
  still: false,
  callouts: {},
  ...o,
});

describe("withAlpha", () => {
  it("adds an alpha to hex and rgb colors", () => {
    expect(withAlpha("#ff6161", 0.5)).toBe("rgba(255, 97, 97, 0.500)");
    expect(withAlpha("#fff", 1)).toBe("rgba(255, 255, 255, 1.000)");
    expect(withAlpha("rgba(13, 23, 27, 0.72)", 0.2)).toBe("rgba(13, 23, 27, 0.200)");
    expect(withAlpha("red", 0.2)).toBe("red");
  });
});

describe("sphereBox and project", () => {
  it("centres the sphere and grows it with the zoom", () => {
    const box = sphereBox(800, 600, 1);
    expect(box).toEqual({ cx: 400, cy: 300, r: 272 });
    expect(sphereBox(800, 600, 1.5).r).toBe(408);
    expect(project([0, 0, 1], { yaw: 0, pitch: 0 }, box)).toEqual({ x: 400, y: 300, z: 1 });
    expect(project([0, 1, 0], { yaw: 0, pitch: 0 }, box).y).toBe(28);
  });
});

describe("drawGlobe", () => {
  const folder = makeFolder({ id: "shop", name: "shop", packageCount: 400 });
  const rows = [makePackage({ folderId: "shop", name: "next", tier: "act", severity: "critical" }), makePackage({ folderId: "shop", name: "ws" })];
  const globe = buildGlobe([folder], rows, 800);
  // Face the project, so its findings are on the front.
  const c = globe.continents[0].centre;
  const facingFrame = frame({ yaw: -Math.atan2(c[0], c[2]), pitch: Math.atan2(c[1], Math.hypot(c[0], c[2])) });

  it("draws the front of the sphere and reports the lit dots and labels on screen", () => {
    const { ctx, calls } = fakeContext();
    const drawn = drawGlobe(ctx, globe, facingFrame, palette);
    expect(drawn.lit.map((h) => h.key).sort()).toEqual(rows.map((r) => r.key).sort());
    expect(drawn.labels).toHaveLength(1);
    expect(drawn.labels[0].folderId).toBe("shop");
    expect(calls).toContain("fillText(3)");
  });

  it("finds the dot or label under the pointer", () => {
    const { ctx } = fakeContext();
    const drawn = drawGlobe(ctx, globe, facingFrame, palette);
    const first = drawn.lit[0];
    expect(hitLit(drawn, first.x + 3, first.y)?.key).toBe(first.key);
    expect(hitLit(drawn, -100, -100)).toBeUndefined();
    const label = drawn.labels[0];
    expect(hitLabel(drawn, label.x + 2, label.y + 2)?.folderId).toBe("shop");
    expect(hitLabel(drawn, -5, -5)).toBeUndefined();
  });

  it("skips the loops when motion is reduced", () => {
    const moving = fakeContext();
    drawGlobe(moving.ctx, globe, facingFrame, palette);
    const still = fakeContext();
    drawGlobe(still.ctx, globe, { ...facingFrame, still: true }, palette);
    // The pulse ring and the sweep are extra arcs.
    const arcs = (calls: string[]) => calls.filter((c) => c.startsWith("arc")).length;
    expect(arcs(still.calls)).toBeLessThan(arcs(moving.calls));
  });

  it("draws leader lines to the callouts", () => {
    const { ctx, calls } = fakeContext();
    const key = rows[0].key;
    drawGlobe(ctx, globe, { ...facingFrame, callouts: { [key]: { x: 780, y: 40 } } }, palette);
    expect(calls.filter((c) => c === "lineTo(2)").length).toBeGreaterThanOrEqual(3);
  });
});
