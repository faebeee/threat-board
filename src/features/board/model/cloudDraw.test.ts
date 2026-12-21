import { describe, expect, it } from "vitest";
import type { InstalledPackage } from "@/shared/api";
import { makePackage } from "@/test/fixtures";
import { buildCloud } from "./cloud";
import { drawCloud, type CloudState } from "./cloudDraw";
import type { MapColors, MapContext } from "./globeDraw";
import { buildRings } from "./rings";

const colors: MapColors = {
  accent: "#45e6d2",
  muted: "#7f9592",
  text: "#e6f2f0",
  bg: "#071013",
  critical: "#ff6161",
  high: "#ff9f45",
  moderate: "#f4cf4e",
  low: "#7cc4ff",
  font: "Inter",
  mono: "Mono",
};

/** A context that records what is drawn. */
function recorder() {
  const calls: string[] = [];
  const ctx: Record<string, unknown> = { canvas: { width: 800, height: 600 }, globalAlpha: 1 };
  for (const name of [
    "save",
    "restore",
    "setTransform",
    "clearRect",
    "beginPath",
    "closePath",
    "moveTo",
    "lineTo",
    "arc",
    "fill",
    "stroke",
    "fillText",
    "strokeText",
    "setLineDash",
  ])
    ctx[name] = (...args: unknown[]) => calls.push(`${name}(${args.map((a) => (typeof a === "number" ? Math.round(a) : String(a))).join(",")})`);
  ctx.measureText = (t: string) => ({ width: t.length * 6 });
  ctx.createRadialGradient = () => ({ addColorStop: () => {} });
  return { ctx: ctx as unknown as MapContext, calls, texts: () => calls.filter((c) => c.startsWith("fillText")).map((c) => c.slice(9).split(",")[0]) };
}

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
const cloud = buildCloud(
  buildRings({ installed: [pkg("lodash"), pkg("express"), pkg("qs", { direct: false, via: ["express"] })], rows: [lodash], lit: () => true }),
);
const state = (o: Partial<CloudState> = {}): CloudState => ({
  cam: { yaw: 0, pitch: 0, zoom: 1 },
  stage: { cx: 400, cy: 300, radius: 240 },
  width: 800,
  height: 600,
  dpr: 2,
  ms: 1000,
  still: false,
  pointed: null,
  named: true,
  monogram: "SH",
  size: 1,
  level: "critical",
  ...o,
});

describe("drawCloud", () => {
  it("draws every package, the project's core and its findings, and says where each finding can be clicked", () => {
    const { ctx, calls, texts } = recorder();
    const targets = drawCloud(ctx, cloud, colors, state());
    expect(calls[0]).toBe("setTransform(2,0,0,2,0,0)");
    // The glow, three packages, the core and its ring, and the finding's dot and pulse.
    expect(calls.filter((c) => c.startsWith("arc(")).length).toBeGreaterThanOrEqual(7);
    expect(texts()).toEqual(["SH", `lodash ${lodash.installs[0].version}`]);
    expect(targets).toHaveLength(1);
    expect(targets[0].key).toBe(lodash.key);
    expect(targets[0].r).toBeGreaterThanOrEqual(12);
  });

  it("names a finding only when pointed at once there are many, with the packages on its chain", () => {
    const quiet = recorder();
    drawCloud(quiet.ctx, cloud, colors, state({ named: false }));
    expect(quiet.texts()).toEqual(["SH"]);
    const pointed = recorder();
    drawCloud(pointed.ctx, cloud, colors, state({ named: false, pointed: lodash.key }));
    expect(pointed.texts()).toContain(`lodash ${lodash.installs[0].version}`);
  });

  it("draws small for a card, without the project's letters", () => {
    const big = recorder();
    const small = recorder();
    drawCloud(big.ctx, cloud, colors, state());
    drawCloud(small.ctx, cloud, colors, state({ size: 0.5, monogram: "", named: false }));
    expect(small.texts()).toEqual([]);
    const radius = (calls: string[]) => calls.filter((c) => c.startsWith("arc(")).map((c) => Number(c.split(",")[2]));
    const sum = (calls: string[]) => radius(calls).reduce((a, b) => a + b, 0);
    expect(sum(small.calls)).toBeLessThan(sum(big.calls));
  });

  it("holds its shape with Reduce Motion: the same frame at any time, with no flowing dashes", () => {
    const a = recorder();
    const b = recorder();
    drawCloud(a.ctx, cloud, colors, state({ still: true, ms: 1000 }));
    drawCloud(b.ctx, cloud, colors, state({ still: true, ms: 9000 }));
    expect(a.calls).toEqual(b.calls);
    expect(a.calls.filter((c) => c.startsWith("setLineDash(5"))).toHaveLength(0);
  });
});
