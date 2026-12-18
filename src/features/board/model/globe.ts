/**
 * The exposure sphere (DESIGN_SPEC.md §16.5) as plain data: every dot is an installed package, every project a
 * "continent" of dots, and every open finding lights one dot of its project. Drawing lives in `drawGlobe.ts`.
 */
import type { Folder, PackageRow, Severity } from "@/shared/api";

export type Vec = readonly [number, number, number];

export interface Continent {
  folderId: string;
  name: string;
  /** Unit vector of the continent's centre. */
  centre: Vec;
  /** Angular radius in radians. */
  radius: number;
  packages: number;
  /** "1 crit · 2 high" for the label. */
  findings: string;
}

export interface Dot {
  v: Vec;
  /** The project the dot belongs to, or null for open sea. */
  folderId: string | null;
  /** Dots that slowly fade in and out; the value is the phase in seconds. */
  twinkle: number | null;
}

export interface LitDot {
  key: string;
  folderId: string;
  name: string;
  severity: Severity;
  /** Pulses: the finding needs action now. */
  act: boolean;
  v: Vec;
}

export interface Arc {
  name: string;
  from: Vec;
  to: Vec;
}

export interface Globe {
  dots: Dot[];
  continents: Continent[];
  lit: LitDot[];
  arcs: Arc[];
}

/** A stable 32-bit hash, so the same package always lands on the same dot. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** `n` points spread evenly over the unit sphere (a Fibonacci lattice). */
export function fibonacci(n: number): Vec[] {
  const out: Vec[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = i * golden;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
}

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The angle between two unit vectors, in radians. */
export const angle = (a: Vec, b: Vec): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/** Turns a vector around the vertical axis by `yaw`, then tilts it by `pitch` (radians). */
export function rotate(v: Vec, yaw: number, pitch: number): Vec {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x = v[0] * cy + v[2] * sy;
  const z = -v[0] * sy + v[2] * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return [x, v[1] * cp - z * sp, v[1] * sp + z * cp];
}

/** The yaw and pitch that turn `v` to face the viewer, for "turn to this project". */
export function facing(v: Vec): { yaw: number; pitch: number } {
  const yaw = -Math.atan2(v[0], v[2]);
  const flat = rotate(v, yaw, 0);
  return { yaw, pitch: Math.atan2(flat[1], flat[2]) };
}

const SHORT: Record<Severity, string> = { critical: "crit", high: "high", moderate: "med", low: "low", unknown: "unrated" };
const ORDER: Severity[] = ["critical", "high", "moderate", "low", "unknown"];

/** "1 crit · 2 high", or "no findings". */
export function findingsLine(rows: PackageRow[]): string {
  const parts = ORDER.map((s) => [s, rows.filter((r) => r.severity === s).length] as const)
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${SHORT[s]}`);
  return parts.join(" · ") || "no findings";
}

/**
 * Lays out the projects as continents and lights a dot for each open finding.
 * Continents are spread over the sphere and sized by their share of installed packages.
 */
export function buildGlobe(folders: Folder[], packages: PackageRow[], count = 2400): Globe {
  const points = fibonacci(count);
  const total = folders.reduce((n, f) => n + Math.max(1, f.packageCount), 0) || 1;
  // Centres come from a small lattice of their own, so continents keep apart.
  const seats = fibonacci(Math.max(4, folders.length * 2 + 2));
  const open = packages.filter((p) => p.tier !== "dismissed");
  const continents: Continent[] = folders.map((f, i) => {
    const seat = seats[(i * 2 + 1) % seats.length];
    const share = Math.max(1, f.packageCount) / total;
    const rows = open.filter((p) => p.folderId === f.id);
    return {
      folderId: f.id,
      name: f.name,
      centre: seat,
      radius: Math.min(0.9, Math.max(0.28, Math.sqrt(share) * (folders.length > 1 ? 1.05 : 0.9))),
      packages: f.packageCount,
      findings: findingsLine(rows),
    };
  });

  const dots: Dot[] = points.map((v, i) => {
    // Coasts wobble a little, so continents don't look like perfect circles.
    const owner = continents.find((c) => angle(v, c.centre) < c.radius * (0.86 + 0.14 * Math.sin(i * 0.37 + hash(c.folderId) % 7)));
    return { v, folderId: owner?.folderId ?? null, twinkle: i % 19 === 0 ? (i * 0.37) % 5 : null };
  });

  const lit: LitDot[] = [];
  for (const c of continents) {
    const land = dots.filter((d) => d.folderId === c.folderId);
    if (!land.length) continue;
    const taken = new Set<number>();
    for (const row of open.filter((p) => p.folderId === c.folderId)) {
      let at = hash(row.key) % land.length;
      while (taken.has(at) && taken.size < land.length) at = (at + 1) % land.length;
      taken.add(at);
      lit.push({ key: row.key, folderId: row.folderId, name: row.name, severity: row.severity, act: row.tier === "act", v: land[at].v });
    }
  }

  // The same vulnerable package in two projects is drawn as an arc between them.
  const arcs: Arc[] = [];
  const byName = new Map<string, LitDot[]>();
  for (const l of lit) byName.set(l.name, [...(byName.get(l.name) ?? []), l]);
  for (const [name, list] of byName) for (let i = 1; i < list.length; i++) if (list[i].folderId !== list[0].folderId) arcs.push({ name, from: list[0].v, to: list[i].v });

  return { dots, continents, lit, arcs };
}
