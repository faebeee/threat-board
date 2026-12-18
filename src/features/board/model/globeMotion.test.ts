import { describe, expect, it } from "vitest";
import { makeFolder, makePackage } from "@/test/fixtures";
import { buildGlobe, type GlobeInput } from "./globe";
import { drag, flyTo, frameOf, hold, morphProgress, retarget, squash, startMotion, step, TIMING } from "./globeMotion";
import { FRONT, project } from "./sphere";

const shop = makeFolder({ packageCount: 30 });
const panel = makeFolder({ id: "/work/panel", name: "panel", packageCount: 30 });
const input = (o: Partial<GlobeInput> = {}): GlobeInput => ({
  projects: [shop, panel],
  packages: [makePackage({ tier: "act" })],
  inventory: null,
  lit: () => true,
  focus: null,
  ...o,
});
const stage = { cx: 300, cy: 200, radius: 150 };
const moving = { still: false, spin: true };

describe("globe motion", () => {
  it("starts facing the globe's front, settled", () => {
    const m = startMotion(buildGlobe(input()), 0);
    expect(project(FRONT, m.cam, stage)).toMatchObject({ x: 300, y: 200 });
    expect(m.cam.zoom).toBe(1);
    expect(morphProgress(m, 0)).toBe(1);
    expect(step(m, 16, 16, stage, moving)).toBe(false);
  });

  it("morphs into one project: dots move, the others fade, the globe dips and the camera flies home", () => {
    const all = buildGlobe(input());
    const m = startMotion(all, 0);
    m.cam = { yaw: 1, pitch: 0.3, zoom: 3 };
    const one = buildGlobe(input({ focus: shop.id }));
    retarget(m, one, 1000);
    const half = 1000 + TIMING.morph / 2;
    const f = frameOf(m, half, false);
    expect(f.focused).toBe(true);
    expect(f.dots.some((d) => d.item.folderId === panel.id && d.alpha > 0 && d.alpha < 1)).toBe(true);
    expect(squash(m, half)).toBeLessThan(0.9);
    expect(step(m, half, 16, stage, moving)).toBe(true);
    step(m, 1000 + TIMING.morph, 16, stage, moving);
    expect(m.cam).toMatchObject({ zoom: 1 });
    expect(project(FRONT, m.cam, stage)).toMatchObject({ x: 300, y: 200 });
    expect(frameOf(m, 1000 + TIMING.morph, false).dots.every((d) => d.item.folderId === shop.id)).toBe(true);
    expect(squash(m, 1000 + TIMING.morph)).toBeCloseTo(1);
  });

  it("moves new data into place quickly without moving the camera", () => {
    const m = startMotion(buildGlobe(input()), 0);
    m.cam = { yaw: 0.5, pitch: 0, zoom: 2 };
    retarget(m, buildGlobe(input({ packages: [] })), 100);
    expect(m.morphLength).toBe(TIMING.update);
    expect(m.fly).toBeNull();
    retarget(m, m.to, 200);
    expect(m.morphStart).toBe(100);
  });

  it("starts a second morph from where the first one is", () => {
    const m = startMotion(buildGlobe(input()), 0);
    retarget(m, buildGlobe(input({ focus: shop.id })), 0);
    retarget(m, buildGlobe(input({ focus: panel.id })), TIMING.morph / 2);
    expect(m.from?.dots.length).toBeGreaterThan(0);
    expect(morphProgress(m, TIMING.morph / 2)).toBe(0);
  });

  it("drifts after a drag and slows down, until held", () => {
    const m = startMotion(buildGlobe(input()), 0);
    drag(m, 20, 0, 16, stage, 0);
    const yaw = m.cam.yaw;
    expect(step(m, 16, 16, stage, moving)).toBe(true);
    expect(m.cam.yaw).toBeGreaterThan(yaw);
    const before = m.drift.x;
    step(m, 32, 16, stage, moving);
    expect(m.drift.x).toBeLessThan(before);
    hold(m, 40);
    expect(m.drift).toEqual({ x: 0, y: 0 });
  });

  it("spins slowly once nobody has touched it for a while, but not zoomed in or with Reduce Motion", () => {
    const m = startMotion(buildGlobe(input()), 0);
    expect(step(m, TIMING.idle - 1, 16, stage, moving)).toBe(false);
    expect(step(m, TIMING.idle + 1, 16, stage, moving)).toBe(true);
    expect(step(m, TIMING.idle + 1, 16, stage, { still: true, spin: true })).toBe(false);
    m.cam.zoom = 2;
    expect(step(m, TIMING.idle + 20, 16, stage, moving)).toBe(false);
  });

  it("flies the camera, or jumps there with Reduce Motion", () => {
    const m = startMotion(buildGlobe(input()), 0);
    flyTo(m, { yaw: 1, pitch: 0.2, zoom: 4 }, 0);
    step(m, TIMING.fly / 2, 16, stage, moving);
    expect(m.cam.yaw).toBeGreaterThan(0);
    expect(m.cam.yaw).toBeLessThan(1);
    flyTo(m, { yaw: -1, pitch: 0, zoom: 1 }, 1000);
    step(m, 1001, 16, stage, { still: true, spin: false });
    expect(m.cam).toEqual({ yaw: -1, pitch: 0, zoom: 1 });
  });
});
