/**
 * Draws one frame of the exposure globe on a 2D canvas (DESIGN_SPEC.md §16.5 "Rendering"): atmosphere, grid,
 * rings, package dots, links, findings, project emblems and the labels that fit. It returns where the things you
 * can point at ended up on screen, so the canvas can tell what is under the pointer and place the tooltip.
 */
import {
  DETAIL_AT,
  placeLabels,
  type Detail,
  type GlobeDot,
  type GlobeFinding,
  type GlobeProject,
  type GlobeRing,
  type LabelBox,
  type Placed,
  type Target,
} from "./globe";
import { ORBIT, satelliteAt, satelliteKey, type Satellite } from "./satellites";
import { fromLatLon, offset, project, slerp, type Camera, type Screen, type Stage, type Vec3 } from "./sphere";

/** Lengths of the loops, in milliseconds. */
export const MOTION = { spin: 240_000, sweep: 12_000, busySweep: 3_000, pulse: 2_200, flow: 1_400 } as const;

/** The ring that grows round an act-now finding and fades: scale and opacity at `ms`. */
export function pulseAt(ms: number): { scale: number; alpha: number } {
  const p = (ms % MOTION.pulse) / MOTION.pulse;
  const eased = 1 - (1 - p) ** 3;
  return { scale: 0.6 + 1.8 * eased, alpha: 0.9 * (1 - eased) };
}

/** How far the dashes of a shared link have moved at `ms`. */
export const flowOffset = (ms: number): number => -((ms % MOTION.flow) / MOTION.flow) * 14;

/** The longitude of the scanning meridian at `ms`: one turn in 12 seconds, or 3 while a check runs. */
export const sweepAt = (ms: number, busy: boolean): number =>
  (((ms % (busy ? MOTION.busySweep : MOTION.sweep)) / (busy ? MOTION.busySweep : MOTION.sweep)) * 2 - 1) * Math.PI;

/** The theme's colours, read from the CSS custom properties, so the canvas matches the rest. */
export interface MapColors {
  accent: string;
  muted: string;
  text: string;
  bg: string;
  critical: string;
  high: string;
  moderate: string;
  low: string;
  font: string;
  mono: string;
}

export function levelColor(colors: MapColors, level: string | null): string {
  switch (level) {
    case "critical":
      return colors.critical;
    case "high":
      return colors.high;
    case "moderate":
      return colors.moderate;
    case "low":
      return colors.low;
    default:
      return colors.accent;
  }
}

/** A hex colour with an opacity, as `rgba()`; any other colour comes back unchanged. */
export function withAlpha(color: string, alpha: number): string {
  const hex = color.trim().replace(/^#/, "");
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return color;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** What the drawing needs of a 2D context, so tests can record the calls. */
export type MapContext = Pick<
  CanvasRenderingContext2D,
  | "save"
  | "restore"
  | "setTransform"
  | "clearRect"
  | "beginPath"
  | "closePath"
  | "moveTo"
  | "lineTo"
  | "arc"
  | "fill"
  | "stroke"
  | "fillText"
  | "strokeText"
  | "setLineDash"
  | "measureText"
  | "createRadialGradient"
> & {
  canvas: { width: number; height: number };
  fillStyle: CanvasRenderingContext2D["fillStyle"];
  strokeStyle: CanvasRenderingContext2D["strokeStyle"];
  lineWidth: number;
  lineDashOffset: number;
  lineJoin: CanvasLineJoin;
  globalAlpha: number;
  shadowBlur: number;
  shadowColor: string;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
};

/** Everything of the globe placed for one frame, with how much of each shows while it morphs. */
export interface GlobeFrame {
  projects: Placed<GlobeProject>[];
  dots: Placed<GlobeDot>[];
  findings: Placed<GlobeFinding>[];
  rings: { ring: GlobeRing; alpha: number }[];
  /** The globe is focused on one project. */
  focused: boolean;
  /** More than four projects: shared links wait until you point at their finding. */
  crowded: boolean;
}

export interface DrawState {
  cam: Camera;
  stage: Stage;
  /** The canvas's size in CSS pixels. */
  width: number;
  height: number;
  dpr: number;
  ms: number;
  /** Reduce Motion: no pulses, flow or sweep. */
  still: boolean;
  busy: boolean;
  /** `finding:<name>`, `project:<id>`, `dot:<key>`, `endpoint:<id>` or `service:<id>`. */
  pointed: string | null;
  detail: Detail;
  /** Where callout cards want a line to their finding: the finding's name and the card's edge on screen. */
  leaders: { name: string; x: number; y: number }[];
  /** Your endpoints and the watched services, on a ring round the globe. */
  satellites?: Satellite[];
}

/** What a frame left on screen: the targets for the pointer, and where each of them is. */
export interface Drawn {
  targets: Target[];
  spots: Map<string, Screen>;
}

/** Above this z a point faces you clearly; between 0 and it, it fades towards the rim. */
const RIM = 0.18;
const rimFade = (z: number) => Math.max(0, Math.min(1, z / RIM));

/** Draws a line along the globe's surface, leaving out the parts behind it. */
function surfaceLine(ctx: MapContext, points: Vec3[], cam: Camera, stage: Stage, closed = false) {
  let pen = false;
  const all = closed ? [...points, points[0]] : points;
  for (const p of all) {
    const s = project(p, cam, stage);
    if (s.z <= 0) {
      pen = false;
      continue;
    }
    if (pen) ctx.lineTo(s.x, s.y);
    else ctx.moveTo(s.x, s.y);
    pen = true;
  }
}

/** The points of a circle on the surface round `centre`, `angle` radians out. */
const circle = (centre: Vec3, angle: number, steps = 96): Vec3[] => Array.from({ length: steps }, (_, i) => offset(centre, angle, (i / steps) * 2 * Math.PI));

/** A hexagon of radius `r`, flat side up, like the logo. */
function hexagon(ctx: MapContext, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    if (i === 0) ctx.moveTo(x + r * Math.cos(a), y + r * Math.sin(a));
    else ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
  }
  ctx.closePath();
}

interface Label extends LabelBox {
  text: string;
  sub: string;
  color: string;
  font: string;
  subFont: string;
  alpha: number;
  align: CanvasTextAlign;
  /** Where the text starts: the box may leave room for a mark. */
  tx: number;
  /** Other places to try when this one is taken. */
  alts?: Partial<Label>[];
}

/** The radius of a project's emblem in pixels: larger with more packages, and larger still when focused on. */
export function emblemRadius(packages: number, zoom: number, focused: boolean): number {
  if (focused) return 34 * Math.min(1.6, Math.pow(zoom, 0.25));
  return Math.min(22, 10 + Math.sqrt(packages) / 4.5) * Math.min(1.8, Math.pow(zoom, 0.3));
}

const SATELLITE_COLOR: Record<Satellite["state"], "accent" | "high" | "critical" | "muted"> = {
  ok: "accent",
  warn: "high",
  degraded: "high",
  error: "critical",
  off: "muted",
};

/** A diamond of radius `r`: no other mark on the globe has this shape. */
function diamond(ctx: MapContext, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
}

/** A triangle of radius `r`, pointing up: the mark of an endpoint. */
function triangle(ctx: MapContext, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y + r * 0.8);
  ctx.lineTo(x - r, y + r * 0.8);
  ctx.closePath();
}

/** Paints a frame of the globe and returns what can be pointed at. */
export function drawGlobe(ctx: MapContext, frame: GlobeFrame, colors: MapColors, s: DrawState): Drawn {
  const { cam, stage, detail } = s;
  const R = stage.radius * cam.zoom;
  const targets: Target[] = [];
  const spots = new Map<string, Screen>();
  const labels: Label[] = [];
  const pointedFinding = s.pointed?.startsWith("finding:") ? frame.findings.find((f) => `finding:${f.item.name}` === s.pointed)?.item : undefined;
  const lightsUp = (folderIds: string[]) => !pointedFinding || folderIds.some((id) => pointedFinding.folderIds.includes(id));
  const fadeOthers = (on: boolean) => (pointedFinding && !on ? 0.18 : 1);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
  ctx.lineJoin = "round";

  // Atmosphere and body.
  const air = ctx.createRadialGradient(stage.cx, stage.cy, R * 0.92, stage.cx, stage.cy, R * 1.22);
  air.addColorStop(0, withAlpha(colors.accent, 0.16));
  air.addColorStop(1, withAlpha(colors.accent, 0));
  ctx.fillStyle = air;
  ctx.beginPath();
  ctx.arc(stage.cx, stage.cy, R * 1.22, 0, Math.PI * 2);
  ctx.fill();
  const body = ctx.createRadialGradient(stage.cx - R * 0.35, stage.cy - R * 0.4, R * 0.1, stage.cx, stage.cy, R);
  body.addColorStop(0, withAlpha(colors.accent, 0.09));
  body.addColorStop(1, withAlpha(colors.bg, 0.92));
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(stage.cx, stage.cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = colors.accent;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Grid: parallels and meridians every 30°.
  ctx.globalAlpha = 0.07;
  ctx.beginPath();
  for (let lat = -60; lat <= 60; lat += 30)
    surfaceLine(
      ctx,
      Array.from({ length: 73 }, (_, i) => fromLatLon((lat * Math.PI) / 180, (i / 72) * 2 * Math.PI)),
      cam,
      stage,
    );
  for (let lon = 0; lon < 180; lon += 30) {
    const l = (lon * Math.PI) / 180;
    surfaceLine(ctx, circle({ x: Math.cos(l), y: 0, z: -Math.sin(l) }, Math.PI / 2), cam, stage, true);
  }
  ctx.stroke();

  // The scanning meridian: the globe is being watched; faster while a check runs.
  if (!s.still) {
    const lon = sweepAt(s.ms, s.busy);
    ctx.globalAlpha = s.busy ? 0.4 : 0.18;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    surfaceLine(
      ctx,
      Array.from({ length: 49 }, (_, i) => fromLatLon(-Math.PI / 2 + (i / 48) * Math.PI, lon)),
      cam,
      stage,
    );
    ctx.stroke();
  }

  // Rings: the regions of the projects, or the depths round a focused one.
  for (const { ring, alpha } of frame.rings) {
    ctx.globalAlpha = alpha * (ring.label ? 0.2 : 0.09);
    ctx.lineWidth = 1;
    ctx.setLineDash(ring.label ? [2, 6] : []);
    ctx.beginPath();
    surfaceLine(ctx, circle(ring.centre, ring.angle), cam, stage, true);
    ctx.stroke();
    ctx.setLineDash([]);
    if (ring.label) {
      // On the ring's point nearest to you, the upper one when it is level.
      let top = project(offset(ring.centre, ring.angle, -Math.PI / 2), cam, stage);
      for (let i = 0; i < 24; i++) {
        const q = project(offset(ring.centre, ring.angle, (i / 24) * 2 * Math.PI), cam, stage);
        if (q.z > top.z + 0.02) top = q;
      }
      if (top.z > 0.02) {
        ctx.globalAlpha = alpha * 0.7 * Math.max(0.5, rimFade(top.z));
        ctx.font = `600 10px ${colors.font}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = colors.muted;
        ctx.fillText(ring.label.toUpperCase(), top.x, top.y - 4);
      }
    }
  }

  // Package dots: one fill per band of opacity, so thousands cost a few calls.
  const buckets = new Map<number, Screen[]>();
  const rDot = detail.dotRadius;
  for (const { item, at, alpha } of frame.dots) {
    const p = project(at, cam, stage);
    if (p.x < -10 || p.y < -10 || p.x > s.width + 10 || p.y > s.height + 10) continue;
    const a = p.z > 0 ? 0.5 * rimFade(p.z) * alpha * fadeOthers(lightsUp([item.folderId])) : 0.06 * alpha;
    const band = Math.round(a * 20) / 20;
    if (band <= 0) continue;
    buckets.set(band, [...(buckets.get(band) ?? []), p]);
    if (p.z < 0.25 || !item.name || alpha < 0.5) continue;
    const named = detail.dotLabels === "all" || (detail.dotLabels === "direct" && item.depth === "direct");
    if (cam.zoom * (frame.focused ? 1.6 : 1) >= DETAIL_AT.direct) {
      spots.set(`dot:${item.key}`, p);
      targets.push({ id: `dot:${item.key}`, x: p.x, y: p.y, r: 7 });
    }
    if (named) {
      const text = detail.versions ? `${item.name} ${item.version}` : item.name;
      ctx.font = `10.5px ${colors.mono}`;
      const w = ctx.measureText(text).width;
      labels.push({
        x: p.x + rDot + 3,
        y: p.y - 7,
        w: w + 2,
        h: 14,
        tx: p.x + rDot + 3,
        alts: [{ x: p.x - rDot - 5 - w, tx: p.x - rDot - 3, align: "right" }],
        priority: item.depth === "direct" ? 2 : 1,
        text,
        sub: "",
        color: colors.muted,
        font: `10.5px ${colors.mono}`,
        subFont: "",
        alpha: rimFade(p.z) * alpha,
        align: "left",
      });
    }
  }
  ctx.fillStyle = colors.accent;
  for (const [a, pts] of buckets) {
    ctx.globalAlpha = a;
    ctx.beginPath();
    for (const p of pts) {
      const r = rDot * (p.z > 0 ? 0.6 + 0.4 * p.z : 0.6);
      ctx.moveTo(p.x + r, p.y);
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  // Links from findings to the projects that have them, along the surface.
  const projectAt = new Map(frame.projects.map((p) => [p.item.id, p]));
  for (const { item: f, at, alpha } of frame.findings) {
    const on = pointedFinding?.name === f.name;
    const shared = f.folderIds.length > 1;
    if (frame.focused && !on) continue;
    if (frame.crowded && shared && !on) continue;
    for (const id of f.folderIds) {
      const hub = projectAt.get(id);
      if (!hub) continue;
      ctx.strokeStyle = levelColor(colors, f.severity);
      ctx.globalAlpha = alpha * Math.min(hub.alpha, 1) * (on ? 1 : shared ? 0.85 : 0.5) * fadeOthers(on);
      ctx.lineWidth = on ? 2.2 : shared ? 1.4 : 1.2;
      ctx.setLineDash(on ? [5, 4] : shared ? [4, 3] : []);
      ctx.lineDashOffset = s.still ? 0 : flowOffset(s.ms);
      ctx.shadowBlur = on ? 6 : 0;
      ctx.shadowColor = ctx.strokeStyle;
      ctx.beginPath();
      surfaceLine(
        ctx,
        Array.from({ length: 25 }, (_, i) => slerp(at, hub.at, i / 24)),
        cam,
        stage,
      );
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.shadowBlur = 0;

  // Lines from the endpoints and services on the ring to their projects, while those face you.
  const satellites = s.satellites ?? [];
  const links = satellites.flatMap((satellite, i) => satellite.folderIds.map((id) => ({ satellite, i, hub: projectAt.get(id) })));
  for (const { satellite, i, hub } of links) {
    if (!hub) continue;
    const from = satelliteAt(i, satellites.length, cam, stage);
    const to = project(hub.at, cam, stage);
    if (to.z <= 0) continue;
    const on = s.pointed === satelliteKey(satellite) || s.pointed === `project:${hub.item.id}`;
    ctx.globalAlpha = Math.min(hub.alpha, 1) * rimFade(to.z) * (on ? 0.9 : 0.28) * fadeOthers(false);
    ctx.strokeStyle = colors[SATELLITE_COLOR[satellite.state]];
    ctx.lineWidth = on ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }

  // Findings, with a pulse round the ones that need action now.
  for (const { item: f, at, alpha } of frame.findings) {
    const p = project(at, cam, stage);
    if (p.z <= 0) continue;
    const on = s.pointed === `finding:${f.name}`;
    const a = alpha * rimFade(p.z) * fadeOthers(on);
    const color = levelColor(colors, f.severity);
    const r = on ? 7 : 4.5;
    if (f.act && !s.still && a > 0.3) {
      const pulse = pulseAt(s.ms);
      ctx.globalAlpha = a * pulse.alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7 * pulse.scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = a;
    ctx.fillStyle = color;
    ctx.strokeStyle = colors.bg;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (alpha < 0.5) continue;
    spots.set(`finding:${f.name}`, p);
    targets.push({ id: `finding:${f.name}`, x: p.x, y: p.y, r: 11 });
    const serious = f.act || f.severity === "critical" || f.severity === "high";
    if (detail.findingLabels === "all" || serious || on) {
      const text = f.folderIds.length > 1 && !frame.focused ? `${f.name} ×${f.folderIds.length}` : f.name;
      ctx.font = `11px ${colors.mono}`;
      const w = ctx.measureText(text).width;
      labels.push({
        x: p.x + r + 4,
        y: p.y - 8,
        w: w + 2,
        h: 16,
        tx: p.x + r + 4,
        alts: [
          { x: p.x - r - 6 - w, tx: p.x - r - 4, align: "right" },
          { x: p.x - w / 2, y: p.y - r - 18, tx: p.x, align: "center" },
          { x: p.x - w / 2, y: p.y + r + 2, tx: p.x, align: "center" },
        ],
        priority: on ? 100 : (f.act ? 20 : 10) + (serious ? 5 : 0),
        text,
        sub: "",
        color: f.severity === "critical" ? colors.critical : colors.text,
        font: `11px ${colors.mono}`,
        subFont: "",
        alpha: a,
        align: "left",
      });
    }
  }

  // Project emblems: a hexagon with two letters, ringed in the colour of the worst finding.
  for (const { item: h, at, alpha } of frame.projects) {
    const p = project(at, cam, stage);
    if (p.z <= 0) continue;
    const on = s.pointed === `project:${h.id}` || (pointedFinding?.folderIds.includes(h.id) ?? false);
    const a = alpha * rimFade(p.z) * fadeOthers(lightsUp([h.id]));
    const r = emblemRadius(h.packages, cam.zoom, frame.focused) * (0.75 + 0.25 * p.z);
    ctx.globalAlpha = a;
    ctx.strokeStyle = levelColor(colors, h.worst ?? "none");
    ctx.lineWidth = on ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
    ctx.globalAlpha = a * (on ? 1 : 0.45);
    ctx.stroke();
    ctx.globalAlpha = a;
    hexagon(ctx, p.x, p.y, r);
    ctx.fillStyle = colors.bg;
    ctx.fill();
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = colors.accent;
    if (h.machine) {
      // A screen on a stand.
      const w = r * 0.9;
      ctx.beginPath();
      ctx.moveTo(p.x - w / 2, p.y - w / 3);
      ctx.lineTo(p.x + w / 2, p.y - w / 3);
      ctx.lineTo(p.x + w / 2, p.y + w / 4);
      ctx.lineTo(p.x - w / 2, p.y + w / 4);
      ctx.closePath();
      ctx.moveTo(p.x, p.y + w / 4);
      ctx.lineTo(p.x, p.y + w / 2.4);
      ctx.moveTo(p.x - w / 4, p.y + w / 2.4);
      ctx.lineTo(p.x + w / 4, p.y + w / 2.4);
      ctx.stroke();
    } else if (r >= 8) {
      ctx.font = `700 ${Math.max(8, Math.round(r * 0.72))}px ${colors.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(h.monogram, p.x, p.y + 0.5);
    }
    if (alpha < 0.5) continue;
    spots.set(`project:${h.id}`, p);
    targets.push({ id: `project:${h.id}`, x: p.x, y: p.y, r: r + 6 });
    const nameFont = frame.focused ? `600 16px ${colors.font}` : `600 13px ${colors.font}`;
    const subFont = frame.focused ? `12px ${colors.font}` : `10.5px ${colors.font}`;
    ctx.font = nameFont;
    const w = ctx.measureText(h.name).width;
    const sub = detail.projectMeta || on ? `${h.packages.toLocaleString("en")} packages · ${h.findings}` : "";
    ctx.font = subFont;
    const sw = sub ? ctx.measureText(sub).width : 0;
    const box = Math.max(w, sw);
    labels.push({
      x: p.x - box / 2,
      y: p.y + r + 8,
      w: box,
      h: sub ? (frame.focused ? 36 : 30) : 17,
      tx: p.x,
      alts: [{ y: p.y - r - 8 - (sub ? (frame.focused ? 36 : 30) : 17) }],
      priority: 1000,
      text: h.name,
      sub,
      color: colors.text,
      font: nameFont,
      subFont,
      alpha: a,
      align: "center",
    });
  }

  // Endpoints as triangles and watched services as diamonds, on a ring of their own, hollow while the state is not known.
  if (satellites.length > 0) {
    ctx.globalAlpha = 0.16 * fadeOthers(false);
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 6]);
    ctx.beginPath();
    ctx.arc(stage.cx, stage.cy, R * ORBIT, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  satellites.forEach((satellite, i) => {
    const p = satelliteAt(i, satellites.length, cam, stage);
    const id = satelliteKey(satellite);
    const on = s.pointed === id;
    const ok = satellite.state === "ok";
    const a = fadeOthers(false);
    const r = on ? 8 : ok ? 5 : 6.5;
    const color = colors[SATELLITE_COLOR[satellite.state]];
    ctx.globalAlpha = a;
    (satellite.kind === "endpoint" ? triangle : diamond)(ctx, p.x, p.y, r);
    ctx.fillStyle = satellite.state === "off" ? colors.bg : color;
    ctx.fill();
    ctx.strokeStyle = satellite.state === "off" ? color : colors.bg;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    spots.set(id, p);
    targets.push({ id, x: p.x, y: p.y, r: 12 });
    // The name stands outside the ring, else inside, below or above. A problem is spelled out only outside, where it
    // covers nothing of the globe; the tooltip always says it.
    const font = `600 12px ${colors.font}`;
    const subFont = `10.5px ${colors.font}`;
    const place = (sub: string, inside: boolean) => {
      ctx.font = font;
      let w = ctx.measureText(satellite.name).width;
      ctx.font = subFont;
      if (sub) w = Math.max(w, ctx.measureText(sub).width);
      const tx = inside ? p.x + r + 5 : p.x - r - 5;
      return { x: inside ? tx : tx - w, y: p.y - 8, w, h: sub ? 30 : 16, tx, sub, align: (inside ? "left" : "right") as CanvasTextAlign };
    };
    const said = ok ? "" : satellite.text;
    const name = place("", false);
    labels.push({
      ...place(said, false),
      alts: [
        place("", false),
        place("", true),
        { ...name, x: p.x - name.w / 2, y: p.y + r + 3, tx: p.x, align: "center" },
        { ...name, x: p.x - name.w / 2, y: p.y - r - 18, tx: p.x, align: "center" },
      ],
      priority: ok ? 900 : 1100,
      text: satellite.name,
      color: ok ? colors.muted : colors.text,
      font,
      subFont,
      alpha: a,
    });
  });

  // Labels that fit, most important first; the rest wait until you zoom in.
  for (const l of placeLabels(labels, s.width, s.height)) {
    ctx.globalAlpha = l.alpha;
    ctx.textAlign = l.align;
    ctx.textBaseline = "top";
    ctx.lineWidth = 4;
    ctx.strokeStyle = colors.bg;
    ctx.font = l.font;
    ctx.fillStyle = l.color;
    ctx.strokeText(l.text, l.tx, l.y + 1);
    ctx.fillText(l.text, l.tx, l.y + 1);
    if (l.sub) {
      ctx.font = l.subFont;
      ctx.fillStyle = colors.muted;
      const y = l.y + (frame.focused ? 21 : 17);
      ctx.strokeText(l.sub, l.tx, y);
      ctx.fillText(l.sub, l.tx, y);
    }
  }

  // A ring round a pointed package.
  if (s.pointed?.startsWith("dot:")) {
    const p = spots.get(s.pointed);
    if (p) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rDot + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Lines from the callout cards to their findings, with an elbow.
  for (const leader of s.leaders) {
    const p = spots.get(`finding:${leader.name}`);
    if (!p) continue;
    ctx.globalAlpha = 0.5 * rimFade(p.z);
    ctx.strokeStyle = colors.critical;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, leader.y);
    ctx.lineTo(leader.x, leader.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return { targets, spots };
}
