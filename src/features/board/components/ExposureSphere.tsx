import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useSnapshot, type PackageRow } from "@/shared/api";
import { SEVERITY_LABEL, SEVERITY_SHORT } from "@/shared/lib/severity";
import { Icon, SeverityChip, useReducedMotion } from "@/shared/ui";
import { SphereTip } from "./SphereTip";
import { drawGlobe, hitLabel, hitLit, type Drawn, type Palette } from "../model/drawGlobe";
import { buildGlobe, facing } from "../model/globe";

export interface ExposureSphereProps {
  /** The project in scope; the others are dimmed. */
  scope: string | null;
  /** A check is running: the sweep speeds up. */
  busy: boolean;
  /** Up to two findings that get a callout card. */
  callouts: PackageRow[];
  onOpen: (key: string) => void;
  onScope: (folderId: string) => void;
}

/** One turn every 120 seconds (DESIGN_SPEC.md §16.11 "Drift"). */
const DRIFT = (Math.PI * 2) / 120;
/** Milliseconds of rest after a drag or hover before the drift starts again. */
const RESUME_AFTER = 4000;
const TILT = -0.32;

function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    accent: v("--accent", "#45e6d2"),
    text: v("--text", "#e8f3f1"),
    text2: v("--text-2", "#a7bab7"),
    muted: v("--muted", "#7f9592"),
    severity: {
      critical: v("--crit", "#ff6161"),
      high: v("--high", "#ff9f45"),
      moderate: v("--med", "#f4cf4e"),
      low: v("--low", "#7cc4ff"),
      unknown: v("--muted", "#7f9592"),
    },
  };
}

/**
 * The exposure sphere (DESIGN_SPEC.md §16.5): every dot an installed package, every project a continent,
 * every open finding a lit dot. It turns slowly on its own, can be dragged, and lit dots open their finding.
 * The canvas is a picture; the list of findings under it is what the keyboard and screen readers use.
 */
export function ExposureSphere({ scope, busy, callouts, onOpen, onScope }: ExposureSphereProps) {
  const { folders, packages } = useSnapshot();
  const globe = useMemo(() => buildGlobe(folders, packages), [folders, packages]);
  const still = useReducedMotion();
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const calloutRefs = useRef(new Map<string, HTMLElement>());
  const drawn = useRef<Drawn | null>(null);
  // Motion state lives in a ref: it changes every frame and must not re-render React.
  const motion = useRef({ yaw: 0.6, pitch: TILT, zoom: 1, target: null as { yaw: number; pitch: number } | null, drag: null as { x: number; y: number } | null, idleSince: 0 });
  const [active, setActive] = useState<string | null>(null);
  const [tip, setTip] = useState<{ key: string; x: number; y: number } | null>(null);
  const live = useRef({ scope, busy, still, active, hovering: false });
  useEffect(() => {
    live.current = { ...live.current, scope, busy, still, active };
  }, [scope, busy, still, active]);

  // Turn to the project in scope.
  useEffect(() => {
    const c = globe.continents.find((x) => x.folderId === scope);
    if (c) {
      const f = facing(c.centre);
      motion.current.target = { yaw: f.yaw, pitch: Math.max(-1, Math.min(1, f.pitch)) };
    }
  }, [scope, globe]);

  useEffect(() => {
    const el = canvas.current;
    const box = stage.current;
    const ctx = el?.getContext("2d");
    if (!el || !box || !ctx) return;
    const palette = readPalette();
    let width = 0;
    let height = 0;
    const resize = () => {
      const rect = box.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      width = rect.width;
      height = rect.height;
      el.width = Math.round(width * dpr);
      el.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    observer?.observe(box);

    const began = performance.now();
    let last = began;
    let lastDraw = 0;
    let frame = requestAnimationFrame(function tick(now: number) {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const m = motion.current;
      const l = live.current;
      const time = (now - began) / 1000;
      const moving = m.drag || m.target;
      // 60 fps while something moves under the hand, 30 otherwise.
      if (!moving && now - lastDraw < 33) return;
      lastDraw = now;
      if (m.target) {
        const k = Math.min(1, dt * 4);
        let dy = m.target.yaw - m.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        m.yaw += dy * k;
        m.pitch += (m.target.pitch - m.pitch) * k;
        if (Math.abs(dy) < 0.002 && Math.abs(m.target.pitch - m.pitch) < 0.002) m.target = null;
      } else if (!l.still && !m.drag && !l.hovering && !l.active && now - m.idleSince > RESUME_AFTER) {
        m.yaw += DRIFT * dt;
      }
      const anchors: Record<string, { x: number; y: number }> = {};
      const origin = el.getBoundingClientRect();
      for (const [key, node] of calloutRefs.current) {
        const r = node.getBoundingClientRect();
        anchors[key] = { x: r.left - origin.left, y: r.top - origin.top + r.height / 2 };
      }
      drawn.current = drawGlobe(
        ctx,
        globe,
        { width, height, yaw: m.yaw, pitch: m.pitch, zoom: m.zoom, time, scope: l.scope, active: l.active, busy: l.busy, still: l.still, callouts: anchors },
        palette,
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [globe]);

  const point = (e: PointerEvent) => {
    const r = canvas.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 };
  };
  const pause = () => {
    motion.current.idleSince = performance.now();
  };

  const onPointerMove = (e: PointerEvent) => {
    const m = motion.current;
    const p = point(e);
    if (m.drag) {
      m.yaw += (p.x - m.drag.x) * 0.006;
      m.pitch = Math.max(-1.2, Math.min(1.2, m.pitch + (p.y - m.drag.y) * 0.006));
      m.drag = p;
      m.target = null;
      return;
    }
    const d = drawn.current;
    const hit = d && hitLit(d, p.x, p.y);
    const label = d && hitLabel(d, p.x, p.y);
    if (canvas.current) canvas.current.dataset.pointer = hit || label ? "true" : "";
    setActive(hit ? hit.key : null);
    setTip(hit ? { key: hit.key, x: hit.x, y: hit.y } : null);
  };
  const onPointerDown = (e: PointerEvent) => {
    const p = point(e);
    const d = drawn.current;
    const hit = d && hitLit(d, p.x, p.y);
    const label = d && hitLabel(d, p.x, p.y);
    if (hit) return onOpen(hit.key);
    if (label) return onScope(label.folderId);
    motion.current.drag = p;
    canvas.current?.setPointerCapture?.(e.pointerId);
  };
  const onPointerUp = () => {
    motion.current.drag = null;
    pause();
  };
  const zoom = (by: number) => {
    motion.current.zoom = Math.max(0.7, Math.min(1.6, motion.current.zoom * by));
  };
  const reset = () => {
    motion.current.zoom = 1;
    motion.current.target = { yaw: 0.6, pitch: TILT };
  };

  // Findings for the keyboard, most urgent first.
  const rank = (row: PackageRow) => (row.tier === "act" ? 0 : 10) + ["critical", "high", "moderate", "low", "unknown"].indexOf(row.severity);
  const findings = packages.filter((p) => p.tier !== "dismissed" && globe.lit.some((l) => l.key === p.key)).sort((a, b) => rank(a) - rank(b));
  const folderName = (id: string) => folders.find((f) => f.id === id)?.name ?? "";
  const tipRow = tip && packages.find((p) => p.key === tip.key);
  const focusFinding = (row: PackageRow) => {
    const l = globe.lit.find((x) => x.key === row.key);
    if (!l) return;
    const f = facing(l.v);
    motion.current.target = { yaw: f.yaw, pitch: Math.max(-1, Math.min(1, f.pitch)) };
    setActive(row.key);
    setTip(null);
  };

  return (
    <div className="sphere">
      <div
        className="sphere-stage"
        ref={stage}
        onPointerEnter={() => {
          live.current.hovering = true;
        }}
        onPointerLeave={() => {
          live.current.hovering = false;
          setActive(null);
          setTip(null);
          pause();
        }}
      >
        <canvas
          ref={canvas}
          className="sphere-canvas"
          aria-hidden="true"
          onPointerMove={onPointerMove}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        {tipRow && tip && <SphereTip row={tipRow} project={folderName(tipRow.folderId)} x={tip.x} y={tip.y} />}
        <div className="sphere-callouts">
          {callouts.slice(0, 2).map((row) => (
            <button
              key={row.key}
              className="callout"
              data-level={row.severity}
              ref={(node) => {
                if (node) calloutRefs.current.set(row.key, node);
                else calloutRefs.current.delete(row.key);
              }}
              onClick={() => onOpen(row.key)}
            >
              <span className="callout-head">
                <SeverityChip level={row.severity}>{SEVERITY_SHORT[row.severity]}</SeverityChip>
                {row.malware ? <span className="flag">Malware</span> : row.exploited && <span className="flag">Exploited</span>}
              </span>
              <strong className="mono">{row.name}</strong>
              <span className="callout-meta mono">
                {row.installs[0]?.version ?? ""}
                {row.fix && (
                  <>
                    {" → "}
                    <span className="ver-new">{row.fix}</span>
                  </>
                )}
                <span className="sans"> · {folderName(row.folderId)}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="sphere-zoom" role="group" aria-label="Zoom">
          <button className="icon-btn" aria-label="Zoom in" onClick={() => zoom(1.15)}>
            <Icon name="plus" size={14} />
          </button>
          <button className="icon-btn" aria-label="Zoom out" onClick={() => zoom(1 / 1.15)}>
            <Icon name="minus" size={14} />
          </button>
          <button className="icon-btn" aria-label="Reset the view" onClick={reset}>
            <Icon name="refresh" size={14} />
          </button>
        </div>
      </div>
      <div className="sphere-foot">
        <span className="legend">
          <span className="key-dot" /> Package
        </span>
        <span className="legend">
          <span className="key-dot" data-level="critical" /> Vulnerable
        </span>
        {globe.arcs.length > 0 && (
          <span className="legend">
            <span className="key-arc" /> Shared vulnerable package
          </span>
        )}
        <span className="spacer" />
        <span className="hint">Drag to turn · click a lit dot to open it</span>
      </div>
      {findings.length === 0 ? (
        <p className="sphere-calm">
          <Icon name="check" size={14} /> Nothing needs action · {packages.length === 0 ? "no findings" : "all findings dismissed"}
        </p>
      ) : (
        <ul className="sphere-findings" aria-label="Findings on the sphere">
          {findings.map((row) => (
            <li key={row.key}>
              <button onFocus={() => focusFinding(row)} onBlur={() => setActive(null)} onClick={() => onOpen(row.key)}>
                {row.name} {row.installs[0]?.version}, {SEVERITY_LABEL[row.severity].toLowerCase()}, {folderName(row.folderId)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

