/**
 * Points on a unit sphere and the camera that looks at it, for the exposure globe (DESIGN_SPEC.md §16.5).
 * x points right, y down and z towards the viewer, as on screen. The camera turns the globe: `yaw` round the
 * vertical axis, then `pitch` round the horizontal one, and draws it orthographically, so only z > 0 faces you.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** The point that faces the viewer when the globe is not turned. */
export const FRONT: Vec3 = { x: 0, y: 0, z: 1 };

export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });

/** The vector scaled to length 1; the front for a zero vector. */
export function normalize(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z);
  return l < 1e-9 ? FRONT : scale(a, 1 / l);
}

/** The angle between two points of the sphere, in radians. */
export const angleBetween = (a: Vec3, b: Vec3): number => Math.acos(Math.min(1, Math.max(-1, dot(a, b))));

/** The point at latitude and longitude (radians); latitude 0, longitude 0 is the front, positive latitude is up. */
export function fromLatLon(lat: number, lon: number): Vec3 {
  return { x: Math.cos(lat) * Math.sin(lon), y: -Math.sin(lat), z: Math.cos(lat) * Math.cos(lon) };
}

/** Latitude and longitude of a point, in radians. */
export function toLatLon(p: Vec3): { lat: number; lon: number } {
  return { lat: Math.asin(Math.min(1, Math.max(-1, -p.y))), lon: Math.atan2(p.x, p.z) };
}

/** The point a fraction `t` of the way from `a` to `b` along the sphere's surface. */
export function slerp(a: Vec3, b: Vec3, t: number): Vec3 {
  const angle = angleBetween(a, b);
  if (angle < 1e-6) return a;
  if (Math.PI - angle < 1e-6) return normalize(add(scale(a, 1 - t), scale(b, t + 1e-3)));
  const s = Math.sin(angle);
  return add(scale(a, Math.sin((1 - t) * angle) / s), scale(b, Math.sin(t * angle) / s));
}

/** The point `distance` radians from `centre`, in the direction `bearing` (0 is right as seen from outside, then clockwise). */
export function offset(centre: Vec3, distance: number, bearing: number): Vec3 {
  const up: Vec3 = Math.abs(centre.y) > 0.999 ? { x: 0, y: 0, z: 1 } : { x: 0, y: -1, z: 0 };
  // Right and down on screen when `centre` faces you.
  const east = normalize(cross(centre, up));
  const south = cross(centre, east);
  const dir = add(scale(east, Math.cos(bearing)), scale(south, Math.sin(bearing)));
  return normalize(add(scale(centre, Math.cos(distance)), scale(dir, Math.sin(distance))));
}

/** Point `i` of `n` spread evenly over the sphere (a Fibonacci lattice). */
export function fibonacci(i: number, n: number): Vec3 {
  const y = 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const t = Math.PI * (3 - Math.sqrt(5)) * i;
  return { x: r * Math.sin(t), y, z: r * Math.cos(t) };
}

export interface Camera {
  /** Turn round the vertical axis, in radians. */
  yaw: number;
  /** Turn round the horizontal axis, in radians, kept within `PITCH`. */
  pitch: number;
  /** 1 shows the whole globe. */
  zoom: number;
}

export const ZOOM = { min: 1, max: 16 } as const;
/** The camera never tips over the poles, so north stays up. */
export const PITCH = 1.45;

/** A point as the camera sees it: still on the unit sphere, with z > 0 facing you. */
export function turn(p: Vec3, cam: Pick<Camera, "yaw" | "pitch">): Vec3 {
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  const x = p.x * cy + p.z * sy;
  const z1 = -p.x * sy + p.z * cy;
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  return { x, y: p.y * cp - z1 * sp, z: p.y * sp + z1 * cp };
}

/** Undoes `turn`: the point of the globe that the camera shows at `seen`. */
export function unturn(seen: Vec3, cam: Pick<Camera, "yaw" | "pitch">): Vec3 {
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const y = seen.y * cp + seen.z * sp;
  const z1 = -seen.y * sp + seen.z * cp;
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  return { x: seen.x * cy - z1 * sy, y, z: seen.x * sy + z1 * cy };
}

/** The camera angles that bring `p` to the front. */
export function facing(p: Vec3): Pick<Camera, "yaw" | "pitch"> {
  const { lat, lon } = toLatLon(p);
  return { yaw: -lon, pitch: Math.max(-PITCH, Math.min(PITCH, -lat)) };
}

/** Where the globe is drawn: its centre in CSS pixels and its radius at zoom 1. */
export interface Stage {
  cx: number;
  cy: number;
  radius: number;
}

/** A point of the globe on screen, in CSS pixels, with `z` > 0 when it faces you. */
export interface Screen {
  x: number;
  y: number;
  z: number;
}

export function project(p: Vec3, cam: Camera, stage: Stage): Screen {
  const t = turn(p, cam);
  const r = stage.radius * cam.zoom;
  return { x: stage.cx + t.x * r, y: stage.cy + t.y * r, z: t.z };
}

/** The point of the globe under a screen position, or null off the globe. */
export function unproject(x: number, y: number, cam: Camera, stage: Stage): Vec3 | null {
  const r = stage.radius * cam.zoom;
  const px = (x - stage.cx) / r;
  const py = (y - stage.cy) / r;
  const d = px * px + py * py;
  if (d > 1) return null;
  return unturn({ x: px, y: py, z: Math.sqrt(1 - d) }, cam);
}

/** Keeps the camera within its limits, and the yaw within one turn. */
export function clampCamera(cam: Camera): Camera {
  const yaw = ((((cam.yaw + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  return { yaw, pitch: Math.max(-PITCH, Math.min(PITCH, cam.pitch)), zoom: Math.max(ZOOM.min, Math.min(ZOOM.max, cam.zoom)) };
}

/** Turns the camera as a drag of `dx`, `dy` pixels does: the surface under the pointer follows it. */
export function dragCamera(cam: Camera, dx: number, dy: number, stage: Stage): Camera {
  const r = stage.radius * cam.zoom;
  return clampCamera({ ...cam, yaw: cam.yaw + dx / r, pitch: cam.pitch - dy / r });
}

/** Zooms by `factor`, keeping the point under the screen position `x`, `y` where it is, as far as the globe allows. */
export function zoomAt(cam: Camera, factor: number, x: number, y: number, stage: Stage): Camera {
  const next = clampCamera({ ...cam, zoom: cam.zoom * factor });
  const held = unproject(x, y, cam, stage);
  if (!held) return next;
  const want = toLatLon(held);
  let out = next;
  // Two corrections get it within a fraction of a pixel; the angles are close to linear at this scale.
  for (let i = 0; i < 2; i++) {
    const now = unproject(x, y, out, stage);
    if (!now) break;
    const got = toLatLon(now);
    out = clampCamera({ ...out, yaw: out.yaw + (got.lon - want.lon), pitch: out.pitch + (got.lat - want.lat) });
  }
  return out;
}

/** The yaw difference from `a` to `b` the short way round, in radians. */
export function yawDelta(a: number, b: number): number {
  const d = (b - a) % (2 * Math.PI);
  return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d;
}

/** The camera a fraction `t` of the way from `a` to `b`, turning the short way. */
export function blendCamera(a: Camera, b: Camera, t: number): Camera {
  return {
    yaw: a.yaw + yawDelta(a.yaw, b.yaw) * t,
    pitch: a.pitch + (b.pitch - a.pitch) * t,
    zoom: a.zoom * Math.pow(b.zoom / a.zoom, t),
  };
}
