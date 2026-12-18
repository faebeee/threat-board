import { describe, expect, it } from "vitest";
import {
  angleBetween,
  blendCamera,
  clampCamera,
  dragCamera,
  facing,
  fibonacci,
  fromLatLon,
  FRONT,
  normalize,
  offset,
  PITCH,
  project,
  slerp,
  toLatLon,
  turn,
  unproject,
  unturn,
  yawDelta,
  zoomAt,
  ZOOM,
  type Vec3,
} from "./sphere";

const close = (a: Vec3, b: Vec3, digits = 6) => {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
  expect(a.z).toBeCloseTo(b.z, digits);
};
const stage = { cx: 400, cy: 300, radius: 200 };
const still = { yaw: 0, pitch: 0, zoom: 1 };

describe("points", () => {
  it("puts latitude 0, longitude 0 at the front, north up and east right", () => {
    close(fromLatLon(0, 0), FRONT);
    close(fromLatLon(Math.PI / 2, 0), { x: 0, y: -1, z: 0 });
    close(fromLatLon(0, Math.PI / 2), { x: 1, y: 0, z: 0 });
    const ll = toLatLon(fromLatLon(0.3, -1.2));
    expect([ll.lat, ll.lon].map((n) => Number(n.toFixed(6)))).toEqual([0.3, -1.2]);
  });

  it("measures angles and goes part of the way along the surface", () => {
    const right = fromLatLon(0, Math.PI / 2);
    expect(angleBetween(FRONT, right)).toBeCloseTo(Math.PI / 2);
    close(slerp(FRONT, right, 0.5), fromLatLon(0, Math.PI / 4));
    close(slerp(FRONT, FRONT, 0.5), FRONT);
    // Opposite points have no single way round; any point at the right distance will do.
    const across = slerp(FRONT, { x: 0, y: 0, z: -1 }, 0.5);
    expect(Math.hypot(across.x, across.y, across.z)).toBeCloseTo(1);
    close(normalize({ x: 0, y: 0, z: 0 }), FRONT);
  });

  it("offsets right at bearing 0 and down at a quarter turn, by the given angle", () => {
    const right = offset(FRONT, 0.4, 0);
    expect(right.x).toBeGreaterThan(0);
    expect(right.y).toBeCloseTo(0);
    const down = offset(FRONT, 0.4, Math.PI / 2);
    expect(down.y).toBeGreaterThan(0);
    expect(angleBetween(FRONT, down)).toBeCloseTo(0.4);
    const pole = { x: 0, y: -1, z: 0 };
    expect(angleBetween(pole, offset(pole, 0.2, 1))).toBeCloseTo(0.2);
  });

  it("spreads points evenly over the whole sphere", () => {
    const pts = Array.from({ length: 40 }, (_, i) => fibonacci(i, 40));
    pts.forEach((p) => expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(1));
    const nearest = pts.map((p, i) => Math.min(...pts.filter((_, j) => j !== i).map((q) => angleBetween(p, q))));
    expect(Math.min(...nearest)).toBeGreaterThan(0.25);
  });
});

describe("camera", () => {
  it("turns and turns back", () => {
    const cam = { yaw: 0.7, pitch: -0.4 };
    const p = fromLatLon(0.2, 1.1);
    close(unturn(turn(p, cam), cam), p);
  });

  it("brings any point to the front", () => {
    for (const p of [fromLatLon(0.5, 2), fromLatLon(-1, -0.4), FRONT]) close(turn(p, facing(p)), FRONT);
    expect(facing({ x: 0, y: -1, z: 0 }).pitch).toBe(-PITCH);
  });

  it("projects onto the stage and back", () => {
    expect(project(FRONT, still, stage)).toEqual({ x: 400, y: 300, z: 1 });
    const edge = project(fromLatLon(0, Math.PI / 2), { ...still, zoom: 2 }, stage);
    expect([edge.x, edge.y, edge.z].map((n) => Math.round(n))).toEqual([800, 300, 0]);
    const p = fromLatLon(0.3, 0.5);
    const s = project(p, still, stage);
    close(unproject(s.x, s.y, still, stage) as Vec3, p);
    expect(unproject(0, 0, still, stage)).toBeNull();
  });

  it("keeps the camera upright, within its zoom and one turn", () => {
    expect(clampCamera({ yaw: 7, pitch: 3, zoom: 40 })).toEqual({ yaw: 7 - 2 * Math.PI, pitch: PITCH, zoom: ZOOM.max });
    expect(clampCamera({ yaw: 0, pitch: -3, zoom: 0.1 })).toMatchObject({ pitch: -PITCH, zoom: ZOOM.min });
  });

  it("drags the surface along with the pointer", () => {
    const p = fromLatLon(0.1, 0.2);
    const before = project(p, still, stage);
    const after = project(p, dragCamera(still, 10, 6, stage), stage);
    expect(after.x - before.x).toBeCloseTo(10, 0);
    expect(after.y - before.y).toBeCloseTo(6, 0);
  });

  it("zooms towards the pointer: the point under it stays there", () => {
    const held = unproject(480, 260, still, stage) as Vec3;
    const cam = zoomAt(still, 3, 480, 260, stage);
    expect(cam.zoom).toBe(3);
    const s = project(held, cam, stage);
    expect(Math.hypot(s.x - 480, s.y - 260)).toBeLessThan(1);
    expect(zoomAt(still, 2, 0, 0, stage)).toEqual({ ...still, zoom: 2 });
  });

  it("blends cameras the short way round", () => {
    expect(yawDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6);
    expect(yawDelta(-3, 3)).toBeCloseTo(6 - 2 * Math.PI);
    const mid = blendCamera({ yaw: 3, pitch: 0, zoom: 1 }, { yaw: -3, pitch: 1, zoom: 4 }, 0.5);
    expect(mid.yaw).toBeCloseTo(3 + Math.PI - 3);
    expect(mid).toMatchObject({ pitch: 0.5, zoom: 2 });
  });
});
