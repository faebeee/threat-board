import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useReducedMotion, useShownMode, useTheme } from "@/shared/ui";
import { buildCloud, cloudSummary, dragTurn, hit, zoomBy, type CloudTarget } from "../model/cloud";
import { drawCloud } from "../model/cloudDraw";
import { monogram } from "../model/globe";
import type { MapColors } from "../model/globeDraw";
import { worstSeverity, type RingsLayout } from "../model/rings";
import type { Camera } from "../model/sphere";

export interface DependencyCloudProps {
  /** The project in the middle. */
  name: string;
  /** Its packages and findings, as the rings lay them out. */
  layout: RingsLayout;
  /** Opens a finding's details. */
  onOpen?: (key: string) => void;
  /**
   * A small picture for a card: it breathes and spins but cannot be turned, zoomed or clicked, names nothing, and is
   * read out as `label` instead of offering its findings as buttons.
   */
  compact?: boolean;
  /** What a compact cloud shows, in words. */
  label?: string;
}

/** With this few findings every one is named; with more, only the one pointed at. */
const NAME_ALL = 6;
/** One turn of the idle spin, in milliseconds. */
const SPIN = 50_000;
/** How long the cloud waits after a drag before it spins again. */
const IDLE = 3_000;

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

/**
 * The dependency helix (DESIGN_SPEC.md §16.13): the project as a lit core in the middle and its installed packages as
 * a breathing helix of dots winding round it, one shell per depth, with each finding glowing in its severity's colour at the
 * end of the chain that pulls it in. Drag to turn it, scroll to zoom; it spins slowly when left alone and holds still
 * with Reduce Motion. Each finding is also a button, reachable from the keyboard, that lights its chain and opens it.
 */
export function DependencyCloud({ name, layout, onOpen = () => {}, compact = false, label }: DependencyCloudProps) {
  const cloud = useMemo(() => buildCloud(layout), [layout]);
  const reduced = useReducedMotion();
  // The canvas reads the theme's colours when it starts drawing, so it starts again in a new theme or mode.
  const theme = useTheme();
  const mode = useShownMode();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const cam = useRef<Camera>({ yaw: 0.5, pitch: -0.3, zoom: 1 });
  const touched = useRef(-Infinity);
  const dragging = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const targets = useRef<CloudTarget[]>([]);
  const kick = useRef<() => void>(() => {});
  const level = worstSeverity(cloud.findings.filter((f) => f.lit).map((f) => f.row)) ?? null;
  // The loop reads the newest values without starting again on each change.
  const latest = useRef({ cloud, pointed, level, name });
  useEffect(() => {
    latest.current = { cloud, pointed, level, name };
    kick.current();
  });

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const colors = readColors(el);
    let frame = 0;
    let last = performance.now();
    let onScreen = true;

    const draw = (now: number) => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      const dpr = window.devicePixelRatio || 1;
      if (el.width !== Math.round(rect.width * dpr) || el.height !== Math.round(rect.height * dpr)) {
        el.width = Math.round(rect.width * dpr);
        el.height = Math.round(rect.height * dpr);
      }
      const dt = Math.min(now - last, 64);
      last = now;
      const p = latest.current;
      if (!reduced && !dragging.current && !p.pointed && now - touched.current > IDLE) {
        cam.current = { ...cam.current, yaw: cam.current.yaw + (dt / SPIN) * 2 * Math.PI };
      }
      targets.current = drawCloud(ctx, p.cloud, colors, {
        cam: cam.current,
        stage: { cx: rect.width / 2, cy: rect.height / 2, radius: Math.min(rect.width, rect.height) * (compact ? 0.44 : 0.4) },
        width: rect.width,
        height: rect.height,
        dpr,
        ms: now,
        still: reduced,
        pointed: p.pointed,
        named: !compact && p.cloud.findings.length <= NAME_ALL,
        monogram: compact ? "" : monogram(p.name),
        size: compact ? 0.6 : 1,
        level: p.level,
      });
      // With Reduce Motion a frame is drawn only when something changed.
      return !reduced;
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
    window.addEventListener("resize", wake);
    // React's wheel listener is passive, so this one is added by hand to keep the page from scrolling.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      touched.current = performance.now();
      cam.current = zoomBy(cam.current, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)));
      kick.current();
    };
    if (!compact) el.addEventListener("wheel", onWheel, { passive: false });
    kick.current();
    return () => {
      cancelAnimationFrame(frame);
      kick.current = () => {};
      observer?.disconnect();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("resize", wake);
      el.removeEventListener("wheel", onWheel);
    };
  }, [reduced, compact, theme, mode]);

  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return hit(targets.current, e.clientX - rect.left, e.clientY - rect.top);
  };
  const point = (key: string | null) => setPointed((current) => (current === key ? current : key));

  if (compact) {
    return (
      <div className="cloud" data-compact role="img" aria-label={label ?? `Dependency helix of ${name}`}>
        <canvas ref={canvas} className="cloud-canvas" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="cloud" role="group" aria-label={`Dependency helix of ${name}. ${cloudSummary(layout)}.`}>
      <canvas
        ref={canvas}
        className="cloud-canvas"
        aria-hidden="true"
        data-pointing={pointed !== null || undefined}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          dragging.current = { x: e.clientX, y: e.clientY, moved: false };
        }}
        onPointerMove={(e) => {
          const d = dragging.current;
          if (d) {
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            if (d.moved || Math.hypot(dx, dy) > 3) {
              d.moved = true;
              d.x = e.clientX;
              d.y = e.clientY;
              touched.current = performance.now();
              cam.current = dragTurn(cam.current, dx, dy);
              kick.current();
            }
            return;
          }
          point(at(e));
        }}
        onPointerUp={(e) => {
          const d = dragging.current;
          dragging.current = null;
          if (d && !d.moved) {
            const key = at(e);
            if (key) onOpen(key);
          }
        }}
        onPointerLeave={() => {
          if (!dragging.current) point(null);
        }}
      />
      <ul className="sr" aria-label="Findings in the helix">
        {cloud.findings.map((f) => (
          <li key={f.row.key}>
            <button onFocus={() => point(f.row.key)} onBlur={() => point(null)} onClick={() => onOpen(f.row.key)}>
              {f.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
