// The radar as a tilted floor with services standing on stems (DESIGN_SPEC.md §16.9).
// Points are projected by hand into one SVG, with HTML buttons for the discs, so text stays sharp.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Folder } from "./api";
import { CATEGORIES, RADIUS, RINGS, RING_LABEL, STATE_LABEL, drawState, stateOf, type Placed } from "./radarModel";
import { Icon, monogram } from "./ui";

const W = 1000;
const H = 760;
const CX = 500;
const CY = 465;
const TILT = 0.42; // vertical squash of the floor
const LIFT = Math.sqrt(1 - TILT * TILT); // how much of a stem's height shows
const UNIT = 10; // floor units per percent of the 2D radar's width
const OUTER = RADIUS.ships * UNIT;
const HEIGHT: Record<string, number> = { incident: 290, degraded: 175, operational: 95, unknown: 70 };
const EDGE: Record<string, string> = { incident: "#FF5C5C", degraded: "#FF9A3D", operational: "#3EE6B0", unknown: "#5A6676" };

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Radar3D(props: { placed: Placed[]; folder: Folder; current: string | undefined; onSelect: (key: string) => void }) {
  const [angle, setAngle] = useState(-24);
  const target = useRef(-24);
  const drag = useRef<{ x: number; a: number; moved: boolean } | null>(null);
  const sweep = useRef<SVGPathElement>(null);

  const cur = useRef(-24);
  const anim = useRef(0);
  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  // Turning to a new angle eases there, unless Reduce Motion is on.
  function turnTo(a: number) {
    target.current = a;
    if (reduced()) {
      cur.current = a;
      return setAngle(a);
    }
    if (anim.current) return;
    const step = () => {
      const d = target.current - cur.current;
      cur.current = Math.abs(d) < 0.5 ? target.current : cur.current + d * 0.18;
      setAngle(cur.current);
      anim.current = cur.current === target.current ? 0 : requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }

  const rad = (angle * Math.PI) / 180;
  const proj = (x: number, y: number, z = 0) => {
    const rx = x * Math.cos(rad) - y * Math.sin(rad);
    const ry = x * Math.sin(rad) + y * Math.cos(rad);
    return [CX + rx, CY + ry * TILT - z * LIFT] as const;
  };
  const polar = (deg: number, r: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [r * Math.cos(a), r * Math.sin(a)] as const;
  };

  // The sweep turns on the floor; it is drawn straight into the path to avoid re-rendering everything.
  const angleRef = useRef(angle);
  angleRef.current = angle;
  useEffect(() => {
    if (reduced()) return;
    let frame = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const start = (((t - t0) / 8000) * 360) % 360;
      const r = (angleRef.current * Math.PI) / 180;
      const pts: string[] = [`${CX} ${CY}`];
      for (let d = 0; d <= 50; d += 5) {
        const a = ((start - d - 90) * Math.PI) / 180;
        const x = OUTER * Math.cos(a);
        const y = OUTER * Math.sin(a);
        pts.push(`${(CX + x * Math.cos(r) - y * Math.sin(r)).toFixed(1)} ${(CY + (x * Math.sin(r) + y * Math.cos(r)) * TILT).toFixed(1)}`);
      }
      sweep.current?.setAttribute("d", `M${pts.join(" L")} Z`);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const nodes = props.placed
    .map((p) => {
      const fx = (p.x - 50) * UNIT;
      const fy = (p.y - 50) * UNIT;
      const state = drawState(p.s);
      const [bx, by] = proj(fx, fy);
      const [tx, ty] = proj(fx, fy, HEIGHT[state]);
      return { ...p, state, bx, by, tx, ty };
    })
    .sort((a, b) => a.by - b.by);

  const [, coreBase] = proj(0, 0);
  const coreTop = coreBase - 44 * LIFT;
  const pct = (x: number, y: number) => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });

  function onKey(e: KeyboardEvent) {
    if (e.target !== e.currentTarget) return;
    if (e.key === "ArrowLeft") turnTo(target.current - 15);
    else if (e.key === "ArrowRight") turnTo(target.current + 15);
    else return;
    e.preventDefault();
  }
  function onDown(e: PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button")) return;
    drag.current = { x: e.clientX, a: angle, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    if (Math.abs(dx) > 2) drag.current.moved = true;
    const a = drag.current.a + dx * 0.4;
    target.current = a;
    cur.current = a;
    setAngle(a);
  }

  return (
    <div className="radar3d-wrap">
      <div className="radar3d-tools">
        <span className="hint">Height shows impact · drag to orbit</span>
        <span className="spacer" />
        <button className="icon-btn" aria-label="Rotate left" onClick={() => turnTo(target.current - 45)}>
          <Icon name="refresh" size={14} />
        </button>
        <button className="icon-btn" aria-label="Rotate right" onClick={() => turnTo(target.current + 45)} style={{ transform: "scaleX(-1)" }}>
          <Icon name="refresh" size={14} />
        </button>
      </div>
      <div
        className="radar3d"
        role="group"
        tabIndex={0}
        aria-label={`Services used by ${props.folder.name}, 3D view. Arrow keys turn it.`}
        onKeyDown={onKey}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={(e) => !(e.target as HTMLElement).closest("button") && turnTo(0)}
      >
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          <defs>
            <linearGradient id="r3d-sweep" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stopColor="#3EE6B0" stopOpacity="0" />
              <stop offset="1" stopColor="#3EE6B0" stopOpacity="0.18" />
            </linearGradient>
          </defs>
          {(
            [
              [RADIUS.ships, "#0F141B", "#1E2733"],
              [RADIUS.runs, "#10161E", "#222C38"],
              [RADIUS.code, "#121A23", "#2A3442"],
            ] as const
          ).map(([r, fill, line]) => (
            <ellipse key={r} cx={CX} cy={CY} rx={r * UNIT} ry={r * UNIT * TILT} fill={fill} stroke={line} />
          ))}
          {CATEGORIES.map((_, i) => {
            const [x1, y1] = proj(...polar(i * 45, RADIUS.code * UNIT));
            const [x2, y2] = proj(...polar(i * 45, OUTER));
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#1A222D" />;
          })}
          <path ref={sweep} fill="url(#r3d-sweep)" />
          <ellipse cx={CX} cy={coreBase} rx={70} ry={70 * TILT} fill="rgba(62,230,176,.12)" />
          <path
            d={`M${CX - 48} ${coreBase} L${CX - 48} ${coreTop} A48 ${48 * TILT} 0 0 1 ${CX + 48} ${coreTop} L${CX + 48} ${coreBase} A48 ${48 * TILT} 0 0 1 ${CX - 48} ${coreBase} Z`}
            fill="#1F8F6E"
          />
          <ellipse cx={CX} cy={coreTop} rx={48} ry={48 * TILT} fill="#3EE6B0" />
          {nodes.map((n) => {
            const edge = EDGE[n.state];
            const loud = n.state === "incident" || n.state === "degraded";
            return (
              <g key={n.s.key}>
                {n.state === "incident" && <ellipse className="r3d-ripple" cx={n.bx} cy={n.by} rx={40} ry={40 * TILT} fill="none" stroke={edge} strokeOpacity={0.7} />}
                <ellipse cx={n.bx} cy={n.by} rx={16} ry={16 * TILT} fill={edge} fillOpacity={0.28} />
                {loud && <line x1={n.bx} y1={n.by} x2={n.tx} y2={n.ty} stroke={edge} strokeOpacity={0.25} strokeWidth={14} strokeLinecap="round" />}
                <line x1={n.bx} y1={n.by} x2={n.tx} y2={n.ty} stroke={edge} strokeWidth={loud ? 4 : 2} strokeDasharray={n.state === "unknown" ? "3 4" : undefined} />
              </g>
            );
          })}
        </svg>
        {CATEGORIES.map((c, i) => {
          const [x, y] = proj(...polar(i * 45 + 22.5, OUTER + 48));
          return (
            <span key={c.id} className="r3d-sector" style={pct(x, y)}>
              {c.label}
            </span>
          );
        })}
        {RINGS.map((r) => {
          // Ring names stay at the front of each ring while the floor turns.
          const y = CY + RADIUS[r.id] * UNIT * TILT;
          return (
            <span key={r.id} className="r3d-ring-label" style={pct(CX, y - 14)}>
              {RING_LABEL[r.id]}
            </span>
          );
        })}
        <span className="r3d-core" style={pct(CX, coreBase + 52)} title={props.folder.path}>
          {props.folder.name}
        </span>
        {nodes.map((n) => (
          <button
            key={n.s.key}
            className="node r3d-node"
            style={pct(n.tx, n.ty)}
            data-state={n.state}
            data-origin={n.s.origin}
            aria-pressed={props.current === n.s.key}
            aria-label={`${n.s.name}, ${STATE_LABEL[stateOf(n.s)]}`}
            onClick={() => props.onSelect(n.s.key)}
          >
            <span className="disc">{monogram(n.s.name)}</span>
            <span className="name">{n.s.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
