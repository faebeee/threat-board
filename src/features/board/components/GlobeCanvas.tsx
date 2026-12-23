import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { Icon, useReducedMotion, useShownMode, useTheme } from "@/shared/ui";
import { detail, pick, type Globe } from "../model/globe";
import { drawGlobe, type Drawn, type MapColors } from "../model/globeDraw";
import { drag, flyTo, frameOf, hold, retarget, squash, startMotion, step, type Motion } from "../model/globeMotion";
import type { Satellite } from "../model/satellites";
import { clampCamera, facing, zoomAt, ZOOM, type Camera, type Stage } from "../model/sphere";

export interface GlobeCanvasProps {
  globe: Globe;
  /** The accessible name: what the globe shows, in numbers. */
  label: string;
  /** `finding:<name>`, `project:<id>`, `dot:<key>`, `endpoint:<id>` or `service:<id>`, as pointed at or focused. */
  pointed: string | null;
  /** Something chosen from the keyboard list: the globe turns to bring it to the front. */
  focusOn: string | null;
  busy: boolean;
  /** More than four projects: shared links wait until you point at their finding. */
  crowded: boolean;
  /** The callout cards, in order, and the findings they belong to: each gets a line to its finding. */
  callouts: { name: string; card: RefObject<HTMLElement | null> }[];
  /** Your endpoints and the watched services, on a ring round the globe. */
  satellites?: Satellite[];
  /** The tooltip's anchor: moved to the pointed thing every frame, and hidden when it turns away. */
  tip: RefObject<HTMLElement | null>;
  /** Something was pointed at, or nothing; `x` is where, as a fraction of the globe's width. */
  onPoint: (id: string | null, x?: number) => void;
  /** A finding, project, package, endpoint or service was clicked. */
  onPick: (id: string) => void;
}

/** Reads the theme's colours for the canvas from the stylesheet. */
function readColors(el: Element): MapColors {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    accent: v("--accent"),
    muted: v("--muted"),
    text: v("--text"),
    bg: v("--bg"),
    critical: v("--crit"),
    high: v("--high"),
    moderate: v("--med"),
    low: v("--low"),
    font: css.fontFamily,
    mono: v("--mono") || "monospace",
  };
}

const KEY_TURN = 0.18;
const ZOOM_STEP = 1.6;

/**
 * The exposure globe on a canvas (DESIGN_SPEC.md §16.5). Drag to turn it, scroll or pinch to zoom towards the
 * pointer, double-click to zoom in on a spot; arrow keys turn it and + and − zoom. It draws in one loop that stops
 * while nothing moves, the globe is off screen or the window is hidden, and with Reduce Motion it does not spin,
 * drift or pulse. The camera lives outside React, so turning the globe never renders a component.
 */
export function GlobeCanvas({ globe, label, pointed, focusOn, busy, crowded, callouts, satellites, tip, onPoint, onPick }: GlobeCanvasProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  // The canvas reads the theme's colours when it starts drawing, so it starts again in a new theme or mode.
  const theme = useTheme();
  const mode = useShownMode();
  const motion = useRef<Motion | null>(null);
  const drawn = useRef<Drawn>({ targets: [], spots: new Map() });
  const stage = useRef<Stage & { w: number; h: number }>({ cx: 0, cy: 0, radius: 1, w: 0, h: 0 });
  const kick = useRef<() => void>(() => {});
  const [view, setView] = useState({ moved: false, zoomed: false, max: false });
  // The loop reads the newest props without starting again on each change.
  const latest = useRef({ pointed, busy, crowded, callouts, satellites, tip, onPoint, onPick });
  useEffect(() => {
    latest.current = { pointed, busy, crowded, callouts, satellites, tip, onPoint, onPick };
    kick.current();
  });

  // The first layout places the camera; later ones morph into place.
  useEffect(() => {
    if (motion.current) retarget(motion.current, globe, performance.now());
    else motion.current = startMotion(globe, performance.now());
    kick.current();
  }, [globe]);

  // Keyboard focus on a finding or project brings it to the front.
  useEffect(() => {
    const m = motion.current;
    const id = focusOn;
    if (!m || !id) return;
    const at = id.startsWith("finding:") ? m.to.findings.find((f) => `finding:${f.name}` === id)?.at : m.to.projects.find((p) => `project:${p.id}` === id)?.at;
    if (at) flyTo(m, { ...facing(at), zoom: Math.max(m.cam.zoom, id.startsWith("finding:") ? 1.8 : 1) }, performance.now());
    kick.current();
  }, [focusOn]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const colors = readColors(el);
    let frame = 0;
    let last = performance.now();
    let onScreen = true;
    let was = "";

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const s = stage.current;
      if (rect.width !== s.w || rect.height !== s.h) {
        stage.current = { w: rect.width, h: rect.height, cx: rect.width / 2, cy: rect.height / 2, radius: Math.min(rect.width, rect.height) * 0.42 };
        const dpr = window.devicePixelRatio || 1;
        el.width = Math.round(rect.width * dpr);
        el.height = Math.round(rect.height * dpr);
      }
      return rect;
    };

    const draw = (now: number) => {
      const m = motion.current;
      if (!m) return false;
      const rect = measure();
      const s = stage.current;
      if (s.w === 0) return false;
      const p = latest.current;
      const dt = Math.min(now - last, 64);
      last = now;
      const more = step(m, now, dt, s, { still: reduced, spin: !p.pointed && m.to.focus === null });
      const shrink = squash(m, now);
      const leaders = p.callouts.flatMap(({ name, card }) => {
        const r = card.current?.getBoundingClientRect();
        return r ? [{ name, x: r.left - rect.left, y: r.top - rect.top + r.height / 2 }] : [];
      });
      drawn.current = drawGlobe(ctx, frameOf(m, now, p.crowded), colors, {
        cam: m.cam,
        stage: { ...s, radius: s.radius * shrink },
        width: s.w,
        height: s.h,
        dpr: window.devicePixelRatio || 1,
        ms: now,
        still: reduced,
        busy: p.busy,
        pointed: p.pointed,
        detail: detail(m.cam.zoom, m.to.focus !== null, m.to.projects.length),
        leaders,
        satellites: p.satellites,
      });
      const anchor = p.tip.current;
      const spot = p.pointed ? drawn.current.spots.get(p.pointed) : undefined;
      if (anchor) {
        anchor.style.setProperty("visibility", spot ? "visible" : "hidden");
        if (spot) anchor.style.setProperty("translate", `${spot.x.toFixed(1)}px ${spot.y.toFixed(1)}px`);
      }
      const home = facing(m.to.front);
      const next = {
        moved: m.cam.zoom > 1.01 || Math.abs(m.cam.pitch - home.pitch) > 0.01 || Math.abs(m.cam.yaw - home.yaw) > 0.01,
        zoomed: m.cam.zoom > ZOOM.min + 0.01,
        max: m.cam.zoom >= ZOOM.max - 0.01,
      };
      // The buttons render only when one of them changes, not every frame.
      const key = JSON.stringify(next);
      if (key !== was) {
        was = key;
        setView(next);
      }
      // Pulses, flow and the sweep keep the loop going unless motion is reduced.
      return more || !reduced;
    };
    const running = () => onScreen && !document.hidden;
    const loop = (now: number) => {
      frame = 0;
      if (draw(now) && running()) frame = requestAnimationFrame(loop);
    };
    kick.current = () => {
      if (frame === 0 && running()) {
        last = performance.now();
        frame = requestAnimationFrame(loop);
      }
    };
    const observer =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver(([entry]) => {
            onScreen = entry.isIntersecting;
            kick.current();
          })
        : null;
    observer?.observe(el);
    const wake = () => kick.current();
    document.addEventListener("visibilitychange", wake);
    // Wheel and pinch zoom towards the pointer. React's wheel listener is passive, so this one is added by hand.
    const onWheel = (e: WheelEvent) => {
      const m = motion.current;
      if (!m) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      hold(m, performance.now());
      m.cam = zoomAt(m.cam, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), e.clientX - rect.left, e.clientY - rect.top, stage.current);
      kick.current();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    kick.current();
    return () => {
      cancelAnimationFrame(frame);
      kick.current = () => {};
      observer?.disconnect();
      document.removeEventListener("visibilitychange", wake);
      el.removeEventListener("wheel", onWheel);
    };
  }, [reduced, theme, mode]);

  const press = useRef<{ x: number; y: number; t: number; dragged: boolean } | null>(null);
  const local = (e: { clientX: number; clientY: number }) => {
    const rect = canvas.current?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  };
  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (motion.current) hold(motion.current, performance.now());
    press.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, dragged: false };
    // Keep the drag when the pointer leaves the globe. It throws for a pointer that is already gone.
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* no capture */
    }
  };
  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = press.current;
    const m = motion.current;
    if (p && m) {
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (!p.dragged && Math.hypot(dx, dy) < 3) return;
      if (!p.dragged) {
        p.dragged = true;
        e.currentTarget.dataset.dragging = "true";
        if (latest.current.pointed) latest.current.onPoint(null);
      }
      drag(m, dx, dy, Math.max(1, e.timeStamp - p.t), stage.current, performance.now());
      press.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, dragged: true };
      kick.current();
      return;
    }
    const { x, y } = local(e);
    const hit = pick(drawn.current.targets, x, y);
    e.currentTarget.dataset.hover = hit ? "true" : "";
    if ((hit?.id ?? null) !== latest.current.pointed) latest.current.onPoint(hit?.id ?? null, hit ? hit.x / (stage.current.w || 1) : undefined);
  };
  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = press.current;
    press.current = null;
    delete e.currentTarget.dataset.dragging;
    if (!p || p.dragged) return;
    const { x, y } = local(e);
    const hit = pick(drawn.current.targets, x, y);
    if (hit) onPick(hit.id);
  };
  const onDoubleClick = (e: { clientX: number; clientY: number }) => {
    const m = motion.current;
    if (!m) return;
    const { x, y } = local(e);
    if (pick(drawn.current.targets, x, y)) return;
    flyTo(m, zoomAt(m.cam, 2, x, y, stage.current), performance.now());
    kick.current();
  };
  const zoomBy = (factor: number) => {
    const m = motion.current;
    if (!m) return;
    const to: Camera = clampCamera({ ...m.cam, zoom: m.cam.zoom * factor });
    flyTo(m, to, performance.now(), 300);
    kick.current();
  };
  const reset = () => {
    const m = motion.current;
    if (!m) return;
    flyTo(m, { ...facing(m.to.front), zoom: 1 }, performance.now());
    kick.current();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLCanvasElement>) => {
    const m = motion.current;
    if (!m) return;
    const turn: Record<string, [number, number]> = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (turn[e.key]) {
      const [yaw, pitch] = turn[e.key];
      flyTo(m, { ...m.cam, yaw: m.cam.yaw + yaw * KEY_TURN, pitch: m.cam.pitch + pitch * KEY_TURN }, performance.now(), 200);
    } else if (e.key === "+" || e.key === "=") zoomBy(ZOOM_STEP);
    else if (e.key === "-") zoomBy(1 / ZOOM_STEP);
    else if (e.key === "0") reset();
    else return;
    e.preventDefault();
    kick.current();
  };

  return (
    <>
      <canvas
        ref={canvas}
        className="globe-canvas"
        aria-label={`${label}. Arrow keys turn the globe, plus and minus zoom, 0 resets the view.`}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (press.current = null)}
        onPointerLeave={() => !press.current && latest.current.pointed && latest.current.onPoint(null)}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
      />
      <div className="map-zoom" role="group" aria-label="Zoom">
        <button className="icon-btn" aria-label="Zoom in" disabled={view.max} onClick={() => zoomBy(ZOOM_STEP)}>
          <Icon name="plus" size={14} />
        </button>
        <button className="icon-btn" aria-label="Zoom out" disabled={!view.zoomed} onClick={() => zoomBy(1 / ZOOM_STEP)}>
          <Icon name="minus" size={14} />
        </button>
        <button className="icon-btn" aria-label="Reset the view" disabled={!view.moved} onClick={reset}>
          <Icon name="refresh" size={14} />
        </button>
      </div>
    </>
  );
}
