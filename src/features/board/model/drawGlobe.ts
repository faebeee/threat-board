/**
 * Draws one frame of the exposure sphere on a 2D canvas (DESIGN_SPEC.md §16.5 and §16.11).
 * Pure apart from the canvas it is given: the same input draws the same frame.
 */
import type { Severity } from "@/shared/api";
import { rotate, type Globe, type Vec } from "./globe";

/** Colors read from the CSS tokens, since a canvas can't use custom properties. */
export interface Palette {
  accent: string;
  text: string;
  text2: string;
  muted: string;
  severity: Record<Severity, string>;
}

export interface Frame {
  width: number;
  height: number;
  yaw: number;
  pitch: number;
  zoom: number;
  /** Seconds since the sphere started, for the loops. */
  time: number;
  /** The project in scope; the others are dimmed. */
  scope: string | null;
  /** The finding under the pointer or focused from the keyboard. */
  active: string | null;
  /** A check is running: the sweep goes faster and brighter. */
  busy: boolean;
  /** Reduce motion: no pulse, twinkle, flow or sweep. */
  still: boolean;
  /** Where the callout cards attach, by finding key, in canvas pixels. */
  callouts: Record<string, { x: number; y: number }>;
}

export interface Hit {
  key: string;
  x: number;
  y: number;
}

export interface LabelHit {
  folderId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What is on screen after a frame, for hit testing and placing the tooltip. */
export interface Drawn {
  cx: number;
  cy: number;
  r: number;
  lit: Hit[];
  labels: LabelHit[];
}

/** Centre and radius of the sphere in a canvas of this size. */
export function sphereBox(width: number, height: number, zoom: number) {
  return { cx: width / 2, cy: height / 2, r: Math.max(10, (Math.min(width, height) / 2 - 28) * zoom) };
}

/** Projects a rotated unit vector to canvas pixels; `z` > 0 faces the viewer. */
export function project(v: Vec, f: Pick<Frame, "yaw" | "pitch">, box: { cx: number; cy: number; r: number }) {
  const [x, y, z] = rotate(v, f.yaw, f.pitch);
  return { x: box.cx + x * box.r, y: box.cy - y * box.r, z };
}

const SWEEP_IDLE = 10;
const SWEEP_BUSY = 2.5;
const PULSE = 2.2;

/** Draws the frame and returns where the lit dots and project labels ended up. */
export function drawGlobe(ctx: CanvasRenderingContext2D, globe: Globe, f: Frame, p: Palette): Drawn {
  const box = sphereBox(f.width, f.height, f.zoom);
  const { cx, cy, r } = box;
  ctx.clearRect(0, 0, f.width, f.height);

  // Halo and body.
  const halo = ctx.createRadialGradient(cx, cy, r * 0.7, cx, cy, r * 1.25);
  halo.addColorStop(0, withAlpha(p.accent, 0.1));
  halo.addColorStop(1, withAlpha(p.accent, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, f.width, f.height);
  const body = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
  body.addColorStop(0, withAlpha(p.accent, 0.07));
  body.addColorStop(1, "rgba(0, 0, 0, 0.35)");
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = withAlpha(p.accent, 0.22);
  ctx.lineWidth = 1;
  ctx.stroke();

  // Dots: land brighter than sea, the scoped project brighter than the rest.
  for (const d of globe.dots) {
    const q = project(d.v, f, box);
    if (q.z <= 0) continue;
    let alpha = d.folderId ? 0.25 + 0.6 * q.z : 0.06 + 0.12 * q.z;
    if (f.scope && d.folderId && d.folderId !== f.scope) alpha *= 0.15;
    if (d.twinkle !== null && !f.still) alpha *= 0.6 + 0.4 * Math.cos(((f.time + d.twinkle) / 5) * Math.PI * 2);
    ctx.fillStyle = withAlpha(p.accent, alpha);
    ctx.beginPath();
    ctx.arc(q.x, q.y, 0.8 + 0.9 * q.z, 0, Math.PI * 2);
    ctx.fill();
  }

  // Arcs between projects that share a vulnerable package; their dashes flow from one to the other.
  ctx.save();
  ctx.setLineDash([3, 4]);
  ctx.lineDashOffset = f.still ? 0 : -(f.time / 1.4) * 14;
  ctx.lineWidth = 1.4;
  for (const a of globe.arcs) {
    const s = project(a.from, f, box);
    const e = project(a.to, f, box);
    if (s.z <= 0 && e.z <= 0) continue;
    const mid = rotate([(a.from[0] + a.to[0]) / 2, (a.from[1] + a.to[1]) / 2, (a.from[2] + a.to[2]) / 2], f.yaw, f.pitch);
    const len = Math.hypot(mid[0], mid[1], mid[2]) || 1;
    const lift = 1.35 / len;
    ctx.strokeStyle = withAlpha(p.severity.critical, 0.75);
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.quadraticCurveTo(cx + mid[0] * r * lift, cy - mid[1] * r * lift, e.x, e.y);
    ctx.stroke();
  }
  ctx.restore();

  // Lit dots: a glow, the dot, a pulse ring for Act now, and a light ring for the active one.
  const lit: Hit[] = [];
  for (const l of globe.lit) {
    const q = project(l.v, f, box);
    if (q.z <= 0.05) continue;
    const dim = f.scope && l.folderId !== f.scope ? 0.25 : 1;
    const color = p.severity[l.severity];
    ctx.fillStyle = withAlpha(color, 0.18 * dim);
    ctx.beginPath();
    ctx.arc(q.x, q.y, 10, 0, Math.PI * 2);
    ctx.fill();
    if (l.act && !f.still && dim === 1) {
      const t = (f.time % PULSE) / PULSE;
      ctx.strokeStyle = withAlpha(color, 0.9 * (1 - t));
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 4 + 14 * t, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = withAlpha(color, dim);
    ctx.beginPath();
    ctx.arc(q.x, q.y, l.severity === "critical" ? 4 : 3.2, 0, Math.PI * 2);
    ctx.fill();
    if (l.key === f.active) {
      ctx.strokeStyle = p.text;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 9, 0, Math.PI * 2);
      ctx.stroke();
    }
    lit.push({ key: l.key, x: q.x, y: q.y });
  }

  // Leader lines to the callout cards.
  ctx.lineWidth = 1.2;
  for (const [key, at] of Object.entries(f.callouts)) {
    const hit = lit.find((h) => h.key === key);
    const l = globe.lit.find((x) => x.key === key);
    if (!hit || !l) continue;
    ctx.strokeStyle = withAlpha(p.severity[l.severity], 0.9);
    ctx.beginPath();
    ctx.moveTo(hit.x, hit.y);
    ctx.lineTo((hit.x + at.x) / 2, at.y);
    ctx.lineTo(at.x, at.y);
    ctx.stroke();
  }

  // Sweep: a soft wedge of light that circles the sphere.
  if (!f.still && "createConicGradient" in ctx) {
    const period = f.busy ? SWEEP_BUSY : SWEEP_IDLE;
    const start = ((f.time % period) / period) * Math.PI * 2;
    const g = ctx.createConicGradient(start, cx, cy);
    const strength = f.busy ? 0.3 : 0.14;
    g.addColorStop(0, withAlpha(p.accent, 0));
    g.addColorStop(0.8, withAlpha(p.accent, 0));
    g.addColorStop(0.985, withAlpha(p.accent, strength));
    g.addColorStop(1, withAlpha(p.accent, 0));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Project labels sit outside the rim, joined to their continent by a thin line.
  const labels: LabelHit[] = [];
  ctx.textBaseline = "top";
  for (const c of globe.continents) {
    const q = project(c.centre, f, box);
    if (q.z <= 0.15) continue;
    const dx = q.x - cx;
    const dy = q.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    const out = { x: cx + (dx / len) * (r + 18), y: cy + (dy / len) * (r + 18) };
    const title = c.name;
    const line = `${c.packages.toLocaleString("en")} packages · ${c.findings}`;
    ctx.font = "600 13px Inter, system-ui, sans-serif";
    const titleWidth = ctx.measureText(title).width;
    ctx.font = "11px Inter, system-ui, sans-serif";
    const w = Math.max(titleWidth, ctx.measureText(line).width) + 20;
    const h = 38;
    const x = Math.min(Math.max(4, dx < 0 ? out.x - w : out.x), f.width - w - 4);
    const y = Math.min(Math.max(4, out.y - h / 2), f.height - h - 4);
    const dimmed = f.scope !== null && f.scope !== c.folderId;
    ctx.globalAlpha = dimmed ? 0.45 : 1;
    ctx.strokeStyle = withAlpha(p.text2, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(q.x, q.y);
    ctx.lineTo(dx < 0 ? x + w : x, y + h / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(q.x, q.y, 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(5, 12, 14, 0.82)";
    ctx.strokeStyle = f.scope === c.folderId ? withAlpha(p.accent, 0.6) : withAlpha(p.accent, 0.14);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = p.text;
    ctx.font = "600 13px Inter, system-ui, sans-serif";
    ctx.fillText(title, x + 10, y + 5);
    ctx.fillStyle = p.text2;
    ctx.font = "11px Inter, system-ui, sans-serif";
    ctx.fillText(line, x + 10, y + 22);
    ctx.globalAlpha = 1;
    labels.push({ folderId: c.folderId, x, y, w, h });
  }

  return { cx, cy, r, lit, labels };
}

/** The finding nearest to a point, within `radius` pixels. */
export function hitLit(drawn: Drawn, x: number, y: number, radius = 9): Hit | undefined {
  let best: Hit | undefined;
  let bestD = radius;
  for (const h of drawn.lit) {
    const d = Math.hypot(h.x - x, h.y - y);
    if (d <= bestD) [best, bestD] = [h, d];
  }
  return best;
}

/** The project label under a point. */
export const hitLabel = (drawn: Drawn, x: number, y: number): LabelHit | undefined =>
  drawn.labels.find((l) => x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h);

/** A color token with a new alpha: works on hex (#rgb, #rrggbb) and rgb()/rgba() values. */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha)).toFixed(3);
  const c = color.trim();
  if (c.startsWith("#")) {
    const hex = c.length === 4 ? [...c.slice(1)].map((x) => x + x).join("") : c.slice(1, 7);
    const n = parseInt(hex, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  const m = /rgba?\(([^,]+),([^,]+),([^,)]+)/.exec(c);
  return m ? `rgba(${m[1].trim()}, ${m[2].trim()}, ${m[3].trim()}, ${a})` : c;
}
