/**
 * How the exposure globe moves (DESIGN_SPEC.md §16.5 "Interaction"): the camera, the morph from one layout to the
 * next, camera flights, the drift after a drag and the slow spin while nobody touches it. Plain data advanced by
 * `step`, so the canvas only has to draw what `frameOf` gives it.
 */
import { blend, ease, type Globe, type GlobeRing } from "./globe";
import type { GlobeFrame } from "./globeDraw";
import { blendCamera, clampCamera, dragCamera, facing, type Camera, type Stage } from "./sphere";

/** Lengths in milliseconds. */
export const TIMING = { morph: 1100, update: 400, fly: 700, idle: 8000 } as const;
/** One turn of the idle spin, in milliseconds. */
const SPIN = 240_000;
/** How much of the drift after a drag is left after 16 ms. */
const FRICTION = 0.92;

type Layout = Pick<Globe, "focus" | "front" | "projects" | "dots" | "findings" | "rings">;

export interface Motion {
  cam: Camera;
  from: Layout | null;
  to: Layout;
  morphStart: number;
  morphLength: number;
  fly: { from: Camera; to: Camera; start: number; length: number } | null;
  /** Drift after a drag, in pixels per millisecond. */
  drift: { x: number; y: number };
  /** When the pointer or keyboard last moved the globe. */
  touched: number;
}

/** The motion of a globe that is shown for the first time: facing its front, nothing moving yet. */
export function startMotion(globe: Layout, now: number): Motion {
  return { cam: { ...facing(globe.front), zoom: 1 }, from: null, to: globe, morphStart: now, morphLength: 0, fly: null, drift: { x: 0, y: 0 }, touched: now };
}

/** How far the morph has come, eased, from 0 to 1. */
export function morphProgress(m: Motion, now: number): number {
  return !m.from || m.morphLength === 0 ? 1 : ease(Math.min(1, Math.max(0, (now - m.morphStart) / m.morphLength)));
}

/** Where everything is at `now`, part way through a morph or settled. */
export function frameOf(m: Motion, now: number, crowded: boolean): GlobeFrame {
  const t = morphProgress(m, now);
  const from = m.from ?? m.to;
  const rings =
    t >= 1
      ? m.to.rings.map((ring) => ({ ring, alpha: 1 }))
      : [...from.rings.map((ring: GlobeRing) => ({ ring, alpha: 1 - t })), ...m.to.rings.map((ring) => ({ ring, alpha: t }))];
  return {
    projects: blend(from.projects, m.to.projects, (p) => p.id, t),
    dots: blend(from.dots, m.to.dots, (d) => d.key, t),
    findings: blend(from.findings, m.to.findings, (f) => f.name, t),
    rings,
    focused: m.to.focus !== null,
    crowded,
  };
}

/** How much smaller the globe is drawn half way through a morph into another project, so it seems to change. */
export const squash = (m: Motion, now: number): number => (m.from && m.from.focus !== m.to.focus ? 1 - 0.14 * Math.sin(Math.PI * morphProgress(m, now)) : 1);

/**
 * Moves to a new layout. A different focus morphs slowly while the camera flies to face it; new data for the same
 * focus moves things into place quickly. A morph that is still running starts from where things are now.
 */
export function retarget(m: Motion, globe: Layout, now: number): void {
  if (globe === m.to) return;
  const settled: Layout =
    morphProgress(m, now) >= 1
      ? m.to
      : (() => {
          const f = frameOf(m, now, false);
          return {
            ...m.to,
            projects: f.projects.filter((p) => p.alpha > 0.5).map((p) => ({ ...p.item, at: p.at })),
            dots: f.dots.filter((p) => p.alpha > 0.5).map((p) => ({ ...p.item, at: p.at })),
            findings: f.findings.filter((p) => p.alpha > 0.5).map((p) => ({ ...p.item, at: p.at })),
          };
        })();
  const refocus = globe.focus !== m.to.focus;
  m.from = settled;
  m.to = globe;
  m.morphStart = now;
  m.morphLength = refocus ? TIMING.morph : TIMING.update;
  if (refocus) {
    m.drift = { x: 0, y: 0 };
    m.fly = { from: m.cam, to: { ...facing(globe.front), zoom: 1 }, start: now, length: TIMING.morph };
  }
}

/** Flies the camera to `to` (from the keyboard, a double click or a button). */
export function flyTo(m: Motion, to: Camera, now: number, length: number = TIMING.fly): void {
  m.drift = { x: 0, y: 0 };
  m.touched = now;
  m.fly = { from: m.cam, to: clampCamera(to), start: now, length };
}

/** Turns the globe as a drag does, and remembers the speed for the drift after it. */
export function drag(m: Motion, dx: number, dy: number, dt: number, stage: Stage, now: number): void {
  m.fly = null;
  m.cam = dragCamera(m.cam, dx, dy, stage);
  const k = dt > 0 ? 1 / dt : 0;
  m.drift = { x: dx * k, y: dy * k };
  m.touched = now;
}

/** Stops the drift, as a finger that holds the globe does. */
export function hold(m: Motion, now: number): void {
  m.drift = { x: 0, y: 0 };
  m.fly = null;
  m.touched = now;
}

/**
 * Advances by `dt` milliseconds and says whether anything still moves. With `still` (Reduce Motion) there is no
 * drift or spin, and flights and morphs jump to their end.
 */
export function step(m: Motion, now: number, dt: number, stage: Stage, { still, spin }: { still: boolean; spin: boolean }): boolean {
  let moving = false;
  if (m.fly) {
    const t = still ? 1 : Math.min(1, (now - m.fly.start) / m.fly.length);
    m.cam = clampCamera(blendCamera(m.fly.from, m.fly.to, ease(t)));
    if (t >= 1) m.fly = null;
    else moving = true;
  } else if (!still && (Math.abs(m.drift.x) > 0.01 || Math.abs(m.drift.y) > 0.01)) {
    m.cam = dragCamera(m.cam, m.drift.x * dt, m.drift.y * dt, stage);
    const keep = Math.pow(FRICTION, dt / 16);
    m.drift = { x: m.drift.x * keep, y: m.drift.y * keep };
    moving = true;
  } else if (!still && spin && now - m.touched > TIMING.idle && m.cam.zoom < 1.3) {
    m.cam = clampCamera({ ...m.cam, yaw: m.cam.yaw + (dt / SPIN) * 2 * Math.PI });
    moving = true;
  }
  if (still && m.from) m.morphLength = 0;
  return moving || morphProgress(m, now) < 1;
}
