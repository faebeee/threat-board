import { describe, expect, it } from "vitest";
import { makeFolder, makePackage } from "@/test/fixtures";
import { satelliteAt, type Satellite } from "./satellites";
import { project } from "./sphere";
import { blend, buildGlobe, detail, type Globe } from "./globe";
import {
  drawGlobe,
  emblemRadius,
  flowOffset,
  levelColor,
  MOTION,
  pulseAt,
  sweepAt,
  withAlpha,
  type DrawState,
  type GlobeFrame,
  type MapColors,
  type MapContext,
} from "./globeDraw";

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

/** A context that records what is drawn, with text 6 px a letter. */
function recorder() {
  const calls: string[] = [];
  const ctx: Record<string, unknown> = { canvas: { width: 1600, height: 1000 }, globalAlpha: 1 };
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push(`${name}(${args.map((a) => (typeof a === "number" ? Math.round(a) : String(a))).join(",")})`);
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
    ctx[name] = record(name);
  ctx.measureText = (t: string) => ({ width: t.length * 6 });
  ctx.createRadialGradient = () => ({ addColorStop: () => {} });
  return { ctx: ctx as unknown as MapContext, calls, texts: () => calls.filter((c) => c.startsWith("fillText")).map((c) => c.slice(9).split(",")[0]) };
}

const shop = makeFolder({ packageCount: 40 });
const panel = makeFolder({ id: "/work/panel", name: "panel", packageCount: 20 });
const packages = [makePackage({ name: "lodash", tier: "act", severity: "critical" }), makePackage({ name: "qs", severity: "low" })];
const inventory = [
  { folderId: shop.id, packages: [{ ecosystem: "npm", name: "react", version: "18.0.0", direct: true, dev: false, imported: true, via: [] }] },
];

const frameOf = (g: Globe): GlobeFrame => ({
  projects: blend([], g.projects, (p) => p.id, 1),
  dots: blend([], g.dots, (d) => d.key, 1),
  findings: blend([], g.findings, (f) => f.name, 1),
  rings: g.rings.map((ring) => ({ ring, alpha: 1 })),
  focused: g.focus !== null,
  crowded: false,
});
const state = (o: Partial<DrawState> = {}): DrawState => ({
  cam: { yaw: 0, pitch: 0, zoom: 1 },
  stage: { cx: 400, cy: 250, radius: 210 },
  width: 800,
  height: 500,
  dpr: 2,
  ms: 0,
  still: true,
  busy: false,
  pointed: null,
  detail: detail(1, false, 2),
  leaders: [],
  ...o,
});

describe("motion and colour", () => {
  it("pulses, flows and sweeps on their own loops", () => {
    expect(pulseAt(0)).toEqual({ scale: 0.6, alpha: 0.9 });
    expect(flowOffset(MOTION.flow / 2)).toBe(-7);
    expect(sweepAt(0, false)).toBeCloseTo(-Math.PI);
    expect(sweepAt(MOTION.busySweep / 2, true)).toBeCloseTo(0);
  });

  it("colours by severity, and adds opacity to hex colours only", () => {
    expect(levelColor(colors, "high")).toBe(colors.high);
    expect(levelColor(colors, null)).toBe(colors.accent);
    expect(withAlpha("#fff", 0.5)).toBe("rgba(255, 255, 255, 0.5)");
    expect(withAlpha("oklch(0.7 0.1 200)", 0.5)).toBe("oklch(0.7 0.1 200)");
  });

  it("sizes emblems by packages and zoom, and the focused one large", () => {
    expect(emblemRadius(16, 1, false)).toBeCloseTo(10 + 4 / 4.5);
    expect(emblemRadius(10_000, 1, false)).toBe(22);
    expect(emblemRadius(16, 4, false)).toBeGreaterThan(emblemRadius(16, 1, false));
    expect(emblemRadius(1, 1, true)).toBe(34);
  });
});

describe("drawGlobe", () => {
  const all = buildGlobe({ projects: [shop, panel], packages, inventory, lit: () => true, focus: null });

  it("draws at the screen's density, names projects and serious findings, and returns what can be pointed at", () => {
    const { ctx, calls, texts } = recorder();
    const drawn = drawGlobe(ctx, frameOf(all), colors, state());
    expect(calls.slice(0, 3)).toEqual(["setTransform(1,0,0,1,0,0)", "clearRect(0,0,1600,1000)", "setTransform(2,0,0,2,0,0)"]);
    expect(texts()).toEqual(expect.arrayContaining(["SH", "PA", "shop", "panel", "lodash"]));
    expect(texts()).not.toContain("qs");
    const ids = drawn.targets.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(["finding:lodash", "finding:qs", `project:${shop.id}`]));
    expect(ids.some((id) => id.startsWith("dot:"))).toBe(false);
  });

  it("names every finding and the packages once zoomed in", () => {
    const { ctx, texts } = recorder();
    const drawn = drawGlobe(
      ctx,
      frameOf(all),
      colors,
      state({ cam: { yaw: 0, pitch: 0, zoom: 4 }, detail: detail(4, false, 2), stage: { cx: 400, cy: 250, radius: 60 } }),
    );
    expect(texts()).toEqual(expect.arrayContaining(["qs", "react"]));
    expect(drawn.targets.some((t) => t.id.startsWith("dot:"))).toBe(true);
  });

  it("focused on one project, labels its depths and shows its name large", () => {
    const one = buildGlobe({ projects: [shop, panel], packages, inventory, lit: () => true, focus: shop.id });
    const { ctx, calls, texts } = recorder();
    drawGlobe(ctx, frameOf(one), colors, state({ detail: detail(1, true, 1) }));
    expect(texts()).toEqual(expect.arrayContaining(["DIRECT", "INDIRECT", "shop", "40 packages · 1 crit · 1 low"]));
    expect(calls.some((c) => c.startsWith("fillText(SH"))).toBe(true);
    // Development-only packages wrap round the back.
    expect(texts()).not.toContain("DEVELOPMENT ONLY");
    const back = recorder();
    drawGlobe(back.ctx, frameOf(one), colors, state({ cam: { yaw: Math.PI, pitch: 0, zoom: 1 }, detail: detail(1, true, 1) }));
    expect(back.texts()).toContain("DEVELOPMENT ONLY");
  });

  it("moves only while motion is allowed: pulses and the sweep need it", () => {
    const still = recorder();
    drawGlobe(still.ctx, frameOf(all), colors, state());
    const moving = recorder();
    drawGlobe(moving.ctx, frameOf(all), colors, state({ still: false, ms: 500 }));
    expect(moving.calls.length).toBeGreaterThan(still.calls.length);
  });

  it("draws a callout's line to its finding, and a ring round a pointed package", () => {
    const { ctx, calls } = recorder();
    const leaders = [{ name: "lodash", x: 700, y: 30 }];
    const drawn = drawGlobe(ctx, frameOf(all), colors, state({ leaders }));
    const f = drawn.spots.get("finding:lodash")!;
    expect(calls).toContain(`lineTo(${Math.round(f.x)},30)`);
    expect(calls).toContain("lineTo(700,30)");
  });

  it("leaves out what is behind the globe", () => {
    const { ctx } = recorder();
    const drawn = drawGlobe(ctx, frameOf(all), colors, state({ cam: { yaw: Math.PI, pitch: 0, zoom: 1 } }));
    expect(drawn.targets).toEqual([]);
  });
});

describe("endpoints round the globe", () => {
  const globe = buildGlobe({ projects: [shop, panel], packages, inventory, lit: () => true, focus: null });
  const endpoint: Satellite = { kind: "endpoint", id: "https://shop.example/", name: "shop.example", state: "error", text: "Down", folderIds: [shop.id] };
  const hub = globe.projects.find((p) => p.id === shop.id)!;
  const round = (n: number) => Math.round(n);

  /** Whether a line runs from the endpoint to its project with this camera. */
  function linked(yaw: number, satellite = endpoint) {
    const { ctx, calls } = recorder();
    const s = state({ cam: { yaw, pitch: 0, zoom: 1 }, satellites: [satellite] });
    const { targets } = drawGlobe(ctx, frameOf(globe), colors, s);
    const from = satelliteAt(0, 1, s.cam, s.stage);
    const to = project(hub.at, s.cam, s.stage);
    const start = calls.indexOf(`moveTo(${round(from.x)},${round(from.y)})`);
    return { targets, faces: to.z > 0, line: start >= 0 && calls[start + 1] === `lineTo(${round(to.x)},${round(to.y)})` };
  }

  it("ties an endpoint to its project while that faces you, and can always be pointed at", () => {
    const front = Math.atan2(hub.at.x, hub.at.z);
    const views = [front, -front, front + Math.PI, Math.PI - front].map((yaw) => linked(yaw));
    expect(new Set(views.map((v) => v.faces))).toEqual(new Set([true, false]));
    for (const v of views) {
      expect(v.line).toBe(v.faces);
      expect(v.targets.map((t) => t.id)).toContain("endpoint:https://shop.example/");
    }
  });

  it("ties a service to the projects that rely on it, and draws no line without one", () => {
    const service: Satellite = { kind: "service", id: "gh", name: "GitHub", state: "ok", text: "Operational", folderIds: [] };
    expect([0, 1, 2, 3].some((yaw) => linked(yaw, service).line)).toBe(false);
    expect([0, 1, 2, 3].some((yaw) => linked(yaw, { ...service, folderIds: [shop.id] }).line)).toBe(true);
  });
});
