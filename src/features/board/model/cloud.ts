/**
 * The dependency helix (DESIGN_SPEC.md §16.13): a project's installed packages as dots in a helix that winds round it
 * in 3D shells, one shell per depth, and its findings with the chains that pull them in. It takes the rings' layout, so the depth of
 * each package, the findings and their chains are worked out once, and gives each package a spot in space that is the
 * same every time. `wobble` makes the cloud breathe like something alive; `see` projects a point with perspective.
 */
import type { PackageRow } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { SEVERITY_LABEL } from "@/shared/lib/severity";
import { unit } from "./exposureMap";
import { RING_LABEL, RINGS, type Ring, type RingsLayout } from "./rings";
import { fibonacci, normalize, slerp, turn, type Camera, type Stage, type Vec3 } from "./sphere";

/** The radius of each depth's shell, as a share of the cloud's radius. */
export const SHELL: Record<Ring, number> = { direct: 0.36, indirect: 0.56, deep: 0.74, dev: 0.92 };

/** How far a dot may sit inside or outside its shell, so the shells read as a cloud and not as spheres. */
const JITTER = 0.07;

/** How far away the eye is, in cloud radii: the nearer, the stronger the perspective. */
const EYE = 3.2;

/** How far a dot may sit beside the helix, in radians round the axis, so it reads as a band of dots and not as a wire. */
export const BAND_WIDTH = 0.7;

/**
 * A direction for `key` on the helix: one turn round the upright axis from top to bottom, the same for the same key
 * every time. Most dots sit near the middle of the band. Every shell winds in step, so the shells form one helix.
 */
export function direction(key: string): Vec3 {
  const down = unit(`${key}#y`);
  const y = 1 - 2 * down;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const t = 2 * Math.PI * down + (unit(`${key}#t`) + unit(`${key}#s`) - 1) * BAND_WIDTH;
  return { x: r * Math.cos(t), y, z: r * Math.sin(t) };
}

/** One installed package. */
export interface CloudDot {
  key: string;
  ring: Ring;
  /** Its direction from the project. */
  dir: Vec3;
  /** Its distance from the project, as a share of the cloud's radius. */
  r: number;
  /** Where it is in its own small breath, in radians. */
  phase: number;
}

/** A package on the way from the project to a finding. */
export interface CloudNode {
  name: string;
  dir: Vec3;
  r: number;
}

/** A finding, where it floats and the chain that pulls it in. */
export interface CloudFinding {
  row: PackageRow;
  lit: boolean;
  ring: Ring;
  dir: Vec3;
  r: number;
  /** The packages drawn on its line, from the project outwards. */
  nodes: CloudNode[];
  /** What the finding is, for its button and its name on screen. */
  label: string;
}

export interface Cloud {
  dots: CloudDot[];
  findings: CloudFinding[];
}

/**
 * Places the rings' packages in space. Dots take a direction on the helix from their key and the radius of their depth's shell,
 * give or take a little. Findings are spread evenly, so none hides another, on the shell of their depth; the packages
 * of their chain lie between the project and them, bending a little towards where they sit themselves.
 */
export function buildCloud(layout: RingsLayout): Cloud {
  const dots = layout.dots.map((d) => ({
    key: d.key,
    ring: d.ring,
    dir: direction(d.key),
    r: SHELL[d.ring] + (unit(`${d.key}#r`) - 0.5) * 2 * JITTER,
    phase: unit(`${d.key}#p`) * 2 * Math.PI,
  }));
  const n = layout.findings.length;
  const findings = layout.findings.map((f, i) => {
    // One finding sits up and to the right in front, where it is seen at once.
    const dir = n === 1 ? normalize({ x: 0.62, y: -0.38, z: 0.68 }) : fibonacci(i, n);
    const r = SHELL[f.ring];
    const nodes = f.nodes.map((node, k) => {
      const share = (k + 1) / (f.nodes.length + 1);
      return { name: node.name, dir: normalize(slerp(dir, direction(node.name), 0.22 * (1 - share))), r: r * share };
    });
    return { row: f.row, lit: f.lit, ring: f.ring, dir, r, nodes, label: findingLabel(f.row, f.via) };
  });
  return { dots, findings };
}

/** A finding in words: its name and version, its severity, and how it gets into the project. */
export function findingLabel(row: PackageRow, via: string[]): string {
  const version = row.installs[0]?.version ?? "";
  const how = via.length ? `pulled in by ${[...via, row.name].join(" › ")}` : "declared by the project";
  return `${row.name}${version ? ` ${version}` : ""}, ${SEVERITY_LABEL[row.severity].toLowerCase()}, ${how}`;
}

/** The cloud in numbers, one depth after another: "Direct: 12 packages, 1 vulnerable. …". */
export function cloudSummary(layout: Pick<RingsLayout, "counts" | "vulnerable">): string {
  return RINGS.map(
    (ring) => `${RING_LABEL[ring]}: ${layout.counts ? plural(layout.counts[ring], "package") : "loading"}, ${layout.vulnerable[ring]} vulnerable`,
  ).join(". ");
}

/**
 * How far out a point is pushed at `ms`, as a factor near 1: slow swells that roll over the surface, so the cloud's
 * outline keeps changing like a living thing, and a small breath of each dot's own.
 */
export function wobble(dir: Vec3, phase: number, ms: number): number {
  const t = ms / 1000;
  const swell = Math.sin(2.1 * dir.x + 0.9 * t) * Math.sin(1.7 * dir.y - 0.7 * t) * Math.cos(1.3 * dir.z + 0.5 * t);
  return 1 + 0.07 * swell + 0.02 * Math.sin(1.6 * t + phase);
}

/** The point `r` along `dir`, pushed by the cloud's breathing at `ms`. */
export const placeAt = (dir: Vec3, r: number, phase: number, ms: number): Vec3 => {
  const k = r * wobble(dir, phase, ms);
  return { x: dir.x * k, y: dir.y * k, z: dir.z * k };
};

/** A point of the cloud on screen: `z` > 0 is in front of the project, and `k` is how much nearer points grow. */
export interface Seen {
  x: number;
  y: number;
  z: number;
  k: number;
}

/** Where a point of the cloud is drawn, turned by the camera and seen in perspective. */
export function see(p: Vec3, cam: Camera, stage: Stage): Seen {
  const t = turn(p, cam);
  const k = EYE / (EYE - t.z);
  const r = stage.radius * cam.zoom * k;
  return { x: stage.cx + t.x * r, y: stage.cy + t.y * r, z: t.z, k };
}

/** A finding as drawn: where it can be clicked. */
export interface CloudTarget {
  key: string;
  x: number;
  y: number;
  r: number;
  z: number;
}

/** The finding under the pointer: the nearest within reach, the one in front when two overlap. */
export function hit(targets: CloudTarget[], x: number, y: number): string | null {
  let best: CloudTarget | null = null;
  for (const t of targets) {
    if (Math.hypot(t.x - x, t.y - y) > t.r) continue;
    if (!best || t.z > best.z) best = t;
  }
  return best?.key ?? null;
}

/** The camera after a drag of `dx`, `dy` pixels: sideways turns the cloud round, up and down tips it, within limits. */
export function dragTurn(cam: Camera, dx: number, dy: number): Camera {
  return { ...cam, yaw: cam.yaw + dx * 0.008, pitch: Math.max(-1.2, Math.min(1.2, cam.pitch - dy * 0.008)) };
}

/** The zoom after a wheel or pinch step, kept between showing the whole cloud and a close look. */
export const zoomBy = (cam: Camera, factor: number): Camera => ({ ...cam, zoom: Math.max(0.7, Math.min(2.6, cam.zoom * factor)) });
