/**
 * Draws the dependency cloud (DESIGN_SPEC.md §16.13) on a 2D canvas: a glow, faint threads from the project to what
 * it declares, every package as a dot that fades with distance, the project as a lit core, and the findings with
 * their chains, back to front. Pure apart from the context it draws on, so tests can record the calls.
 */
import type { Severity } from "@/shared/api";
import { placeAt, see, type Cloud, type CloudTarget } from "./cloud";
import { levelColor, pulseAt, withAlpha, type MapColors, type MapContext } from "./globeDraw";
import type { Ring } from "./rings";
import type { Camera, Stage } from "./sphere";

export interface CloudState {
  cam: Camera;
  stage: Stage;
  width: number;
  height: number;
  dpr: number;
  /** The time, which moves the breathing, the pulses and the flow along the chains. */
  ms: number;
  /** Reduce Motion: the cloud holds its shape and nothing pulses or flows. */
  still: boolean;
  /** The key of the finding pointed at or focused, whose chain is named. */
  pointed: string | null;
  /** Few findings: every one is named, not only the one pointed at. */
  named: boolean;
  /** The project's letters, written on its core; empty to leave them out. */
  monogram: string;
  /** How large dots and lines are drawn: 1 on the project's page, less in a card. */
  size: number;
  /** The worst lit finding, whose colour rings the core. */
  level: Severity | null;
}

const DOT: Record<Ring, number> = { direct: 2.1, indirect: 1.5, deep: 1.3, dev: 1.3 };
const DOT_ALPHA: Record<Ring, number> = { direct: 0.95, indirect: 0.75, deep: 0.6, dev: 0.45 };
/** The core's radius, as a share of the cloud's. */
const CORE = 0.12;

/** Draws one frame of the cloud and says where each finding can be clicked. */
export function drawCloud(ctx: MapContext, cloud: Cloud, colors: MapColors, s: CloudState): CloudTarget[] {
  const ms = s.still ? 0 : s.ms;
  const R = s.stage.radius * s.cam.zoom;
  ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
  ctx.clearRect(0, 0, s.width, s.height);
  const { cx, cy } = s.stage;
  const dotColor: Record<Ring, string> = { direct: colors.accent, indirect: colors.accent, deep: colors.text, dev: colors.muted };

  // The glow the cloud floats in.
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.15);
  glow.addColorStop(0, withAlpha(colors.accent, 0.16));
  glow.addColorStop(0.45, withAlpha(colors.accent, 0.05));
  glow.addColorStop(1, withAlpha(colors.accent, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.15, 0, Math.PI * 2);
  ctx.fill();

  const seen = cloud.dots.map((d) => ({ d, at: see(placeAt(d.dir, d.r, d.phase, ms), s.cam, s.stage) }));

  // Threads from the project to every package it declares, like the strands of a cell.
  ctx.lineWidth = 0.6;
  for (const { d, at } of seen) {
    if (d.ring !== "direct") continue;
    ctx.strokeStyle = withAlpha(colors.accent, 0.05 + 0.07 * ((at.z + 1) / 2));
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(at.x, at.y);
    ctx.stroke();
  }

  const dots = (front: boolean) => {
    for (const { d, at } of seen) {
      if (at.z >= 0 !== front) continue;
      ctx.globalAlpha = DOT_ALPHA[d.ring] * (0.18 + 0.82 * ((at.z + 1) / 2));
      ctx.fillStyle = dotColor[d.ring];
      ctx.beginPath();
      ctx.arc(at.x, at.y, DOT[d.ring] * at.k * s.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  // What lies behind the project, then the project, then what lies in front of it.
  dots(false);
  drawCore(ctx, colors, s, cx, cy, R * CORE * (1 + (s.still ? 0 : 0.03 * Math.sin(ms / 900))));
  dots(true);

  const findings = cloud.findings
    .map((f) => ({ f, at: see(placeAt(f.dir, f.r, 0, ms), s.cam, s.stage), nodes: f.nodes.map((n) => see(placeAt(n.dir, n.r, 0, ms), s.cam, s.stage)) }))
    .sort((a, b) => a.at.z - b.at.z);
  const targets: CloudTarget[] = [];
  const pulse = pulseAt(s.ms);

  for (const { f, at, nodes } of findings) {
    const color = levelColor(colors, f.row.severity);
    const pointed = s.pointed === f.row.key;
    const depth = 0.35 + 0.65 * ((at.z + 1) / 2);
    const strength = (pointed ? 1 : f.lit ? 0.75 : 0.18) * depth;

    // The chain: from the project through the packages that pull the finding in.
    ctx.strokeStyle = withAlpha(color, strength);
    ctx.lineWidth = (pointed ? 2.2 : 1.3) * s.size;
    ctx.setLineDash(f.row.tier === "act" && !s.still ? [5, 5] : []);
    ctx.lineDashOffset = -((s.ms / 50) % 10);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (const n of nodes) ctx.lineTo(n.x, n.y);
    ctx.lineTo(at.x, at.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = withAlpha(color, strength);
    for (const n of nodes) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, 2.4 * n.k * s.size, 0, Math.PI * 2);
      ctx.fill();
    }

    if (f.row.tier === "act" && f.lit && !s.still) {
      ctx.strokeStyle = withAlpha(color, pulse.alpha * depth);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(at.x, at.y, 6 * at.k * pulse.scale * s.size, 0, Math.PI * 2);
      ctx.stroke();
    }

    const size = (pointed ? 6.5 : 5) * at.k * s.size;
    ctx.shadowColor = color;
    ctx.shadowBlur = f.lit || pointed ? 14 : 0;
    ctx.globalAlpha = f.lit || pointed ? depth : 0.35 * depth;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(at.x, at.y, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;

    if (pointed || (s.named && f.lit)) {
      const right = at.x >= cx;
      ctx.font = `500 12px ${colors.font}`;
      ctx.textAlign = right ? "left" : "right";
      ctx.textBaseline = "middle";
      ctx.fillStyle = withAlpha(colors.text, pointed ? 1 : 0.85 * depth);
      const version = f.row.installs[0]?.version ?? "";
      ctx.fillText(`${f.row.name} ${version}`.trim(), at.x + (right ? size + 6 : -size - 6), at.y);
      if (pointed) {
        ctx.font = `11px ${colors.mono}`;
        ctx.fillStyle = withAlpha(colors.text, 0.7);
        f.nodes.forEach((n, i) => {
          ctx.textAlign = "center";
          ctx.fillText(n.name, nodes[i].x, nodes[i].y - 9);
        });
      }
    }
    targets.push({ key: f.row.key, x: at.x, y: at.y, r: Math.max(12, size + 6), z: at.z });
  }
  return targets;
}

/** The project: a lit sphere ringed in the colour of its worst finding, with its letters. */
function drawCore(ctx: MapContext, colors: MapColors, s: CloudState, cx: number, cy: number, r: number) {
  const ring = s.level ? levelColor(colors, s.level) : colors.accent;
  const body = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
  body.addColorStop(0, withAlpha(colors.accent, 0.55));
  body.addColorStop(0.6, withAlpha(colors.accent, 0.18));
  body.addColorStop(1, withAlpha(colors.bg, 0.9));
  ctx.shadowColor = ring;
  ctx.shadowBlur = 24;
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = withAlpha(ring, 0.9);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  if (!s.monogram) return;
  ctx.font = `600 ${Math.round(Math.max(11, r * 0.55))}px ${colors.font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = colors.text;
  ctx.fillText(s.monogram, cx, cy + 1);
}
