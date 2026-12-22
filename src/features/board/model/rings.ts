/**
 * Dependency rings (DESIGN_SPEC.md §16.13, and §16.5 "Flat" for several projects): every installed package as a dot
 * on the ring of its depth, and every finding with the chain of packages that pulls it in. Positions are in a unit
 * circle centred on the project, or on the cluster of projects, the same for the same packages every time.
 */
import type { InstalledPackage, PackageRow, Severity } from "@/shared/api";
import { hash, unit, urgencyRank } from "./exposureMap";
import { monogram } from "./globe";

/** The rings from the inside out: what the project declares, what that pulls in, deeper still, and development only. */
export type Ring = "direct" | "indirect" | "deep" | "dev";

/** The rings in drawing order, inside first. */
export const RINGS: readonly Ring[] = ["direct", "indirect", "deep", "dev"];

/** Each ring's name as the screen writes it. */
export const RING_LABEL: Record<Ring, string> = { direct: "Direct", indirect: "Indirect", deep: "Deep", dev: "Development only" };

/** The middle of each ring's band, as a share of the outer radius. */
export const RING_RADIUS: Record<Ring, number> = { direct: 0.36, indirect: 0.52, deep: 0.67, dev: 0.82 };

/** Half the width of a ring's band. */
export const BAND = 0.05;

/** Where the outer scale and the findings' arcs sit. */
export const SCALE_RADIUS = 0.94;

/** The ring a package sits on: development only first, then by how many packages stand between it and the project. */
export function ringOf(p: Pick<InstalledPackage, "direct" | "dev" | "via">): Ring {
  if (p.dev) return "dev";
  if (p.direct) return "direct";
  return p.via.length >= 2 ? "deep" : "indirect";
}

/** A point in the unit circle, 0 at the top and turning clockwise. */
export interface Point {
  x: number;
  y: number;
}

/** The point at `radius` and `angle` (radians from the top, clockwise). */
export const polar = (radius: number, angle: number): Point => ({ x: radius * Math.sin(angle), y: -radius * Math.cos(angle) });

/** One installed package. */
export interface RingDot extends Point {
  key: string;
  ring: Ring;
}

/** A package on the way from the project to a finding. */
export interface ChainNode extends Point {
  name: string;
  ring: Ring;
}

/** A finding, where it sits and how it gets into the project. */
export interface RingFinding extends Point {
  /** The most urgent of its rows: the one its details open. */
  row: PackageRow;
  /** The projects that have it, the one whose chain is drawn first. */
  folderIds: string[];
  /** Where its lines start: the middle for one project, else each of its projects' emblems, in `folderIds` order. */
  origins: Point[];
  ring: Ring;
  angle: number;
  /** The whole chain that pulls it in, from a package the project declares down to its parent. */
  via: string[];
  /** The packages drawn on its line: all of a short chain, the first and last of a long one. */
  nodes: ChainNode[];
  /** Packages of the chain left off the line. */
  skipped: number;
  /** Lit by the filter. */
  lit: boolean;
}

/** A project's emblem in the cluster in the middle of the rings. */
export interface RingProject extends Point {
  id: string;
  name: string;
  monogram: string;
  /** The emblem's radius. */
  r: number;
  /** This computer: shown, but not a project you can focus on. */
  machine: boolean;
  /** The severity of its worst lit finding. */
  level?: Severity;
}

/** Everything the rings draw. `counts` is null while the installed packages are not known. */
export interface RingsLayout {
  /** The cluster in the middle; empty when the rings belong to one project, drawn as the plain centre. */
  projects: RingProject[];
  dots: RingDot[];
  findings: RingFinding[];
  counts: Record<Ring, number> | null;
  vulnerable: Record<Ring, number>;
}

export interface RingsInput {
  /** The project's installed packages, or null while they load. */
  installed: InstalledPackage[] | null;
  /** The project's findings that are not set aside. */
  rows: PackageRow[];
  lit: (row: PackageRow) => boolean;
  /** At most this many dots are drawn; the rest of a crowded ring is left out evenly. */
  maxDots?: number;
}

/** One project of a cluster. */
export interface ClusterInput {
  id: string;
  name: string;
  machine?: boolean;
  /** Its installed packages, or null while they load. */
  installed: InstalledPackage[] | null;
  /** Its findings that are not set aside. */
  rows: PackageRow[];
}

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const SEVERITY_ORDER: Severity[] = ["critical", "high", "moderate", "low", "unknown"];
/** Findings closer than this (radians) are pushed apart, so their labels do not sit on each other. */
const MIN_GAP = 0.32;
/** The emblem of a project drawn alone; the cluster's emblems are smaller. */
export const CORE_RADIUS = 0.14;
/** Up to this many projects stand in one circle; more are packed in a disc. */
const CIRCLE = 7;

/** The rings of one project. */
export function buildRings({ installed, rows, lit, maxDots = 1400 }: RingsInput): RingsLayout {
  return { projects: [], ...layoutRings([{ id: "", at: { x: 0, y: 0 }, installed, rows }], lit, maxDots) };
}

/**
 * The rings of several projects in one chart: their emblems clustered in the middle, every installed package once on
 * the ring of its shallowest depth, and every vulnerable package once, with a line from each project that has it.
 */
export function buildCluster({
  projects,
  lit,
  maxDots = 1400,
}: {
  projects: ClusterInput[];
  lit: (row: PackageRow) => boolean;
  maxDots?: number;
}): RingsLayout {
  const spots = clusterSpots(projects.length);
  const placed = projects.map((p, i): RingProject => {
    return { id: p.id, name: p.name, monogram: monogram(p.name), machine: p.machine ?? false, level: worstSeverity(p.rows.filter(lit)), ...spots[i] };
  });
  const sources = projects.map((p, i) => ({ id: p.id, at: { x: placed[i].x, y: placed[i].y }, installed: p.installed, rows: p.rows }));
  return { projects: placed, ...layoutRings(sources, lit, maxDots) };
}

/** Where `n` emblems sit, and how large: one in the middle, a circle of up to seven, or a packed disc for more. */
export function clusterSpots(n: number): (Point & { r: number })[] {
  if (n === 1) return [{ x: 0, y: 0, r: CORE_RADIUS }];
  if (n <= CIRCLE) {
    const d = 0.13;
    const r = Math.min(0.075, d * Math.sin(Math.PI / n) * 0.85);
    return Array.from({ length: n }, (_, i) => ({ ...polar(d, (i / n) * TAU), r }));
  }
  const r = (0.2 / Math.sqrt(n)) * 0.6;
  return Array.from({ length: n }, (_, i) => ({ ...polar(0.2 * Math.sqrt((i + 0.5) / n), i * GOLDEN), r }));
}

interface Source {
  id: string;
  at: Point;
  installed: InstalledPackage[] | null;
  rows: PackageRow[];
}

/** The dots and findings of the given projects, each package and each vulnerable package once. */
function layoutRings(sources: Source[], lit: (row: PackageRow) => boolean, maxDots: number): Omit<RingsLayout, "projects"> {
  const names = sources.map((src) => {
    const byName = new Map<string, InstalledPackage>();
    for (const p of src.installed ?? []) {
      const known = byName.get(`${p.ecosystem}|${p.name}`);
      // The entry closest to the project speaks for every version of a package.
      if (!known || closeness(p) < closeness(known)) byName.set(`${p.ecosystem}|${p.name}`, p);
    }
    return byName;
  });

  // The same vulnerable package in several projects is one finding.
  const groups = new Map<string, { source: number; row: PackageRow; own?: InstalledPackage }[]>();
  sources.forEach((src, i) => {
    for (const row of src.rows) {
      const id = `${row.ecosystem}|${row.name}`;
      groups.set(id, [...(groups.get(id) ?? []), { source: i, row, own: names[i].get(id) }]);
    }
  });

  const findings = spread(
    [...groups.values()]
      .map((entries) => {
        // The project where it sits shallowest draws its chain; the most urgent row speaks for it.
        const byDepth = [...entries].sort((a, b) => depthRank(a) - depthRank(b) || urgencyRank(a.row) - urgencyRank(b.row));
        const first = byDepth[0];
        const row = [...entries].sort((a, b) => urgencyRank(a.row) - urgencyRank(b.row))[0].row;
        const order = [...new Set(byDepth.map((e) => e.source))];
        const ring: Ring = first.own ? ringOf(first.own) : first.row.dev ? "dev" : first.row.direct ? "direct" : "indirect";
        return {
          row,
          ring,
          via: first.own?.via ?? [],
          source: first.source,
          order,
          lit: entries.some((e) => lit(e.row)),
          angle: unit(row.name) * TAU,
        };
      })
      .sort((a, b) => a.angle - b.angle || a.row.key.localeCompare(b.row.key)),
  ).map(({ row, ring, via, source, order, lit: isLit, angle }): RingFinding => {
    const byName = names[source];
    const shown = via.length > 3 ? [via[0], via[via.length - 1]] : via;
    const nodes = shown.map((name, i): ChainNode => {
      const parent = byName.get(`${row.ecosystem}|${name}`);
      const parentRing = parent ? ringOf(parent) : i === 0 ? "direct" : i === 1 && shown.length === via.length ? "indirect" : "deep";
      // Each step bends a little to one side, so a chain reads as a path and not as a spoke.
      // A parent on the finding's own ring moves further aside, so their names do not meet.
      const bend = (unit(`${row.name}>${name}`) < 0.5 ? -1 : 1) * (0.05 * (shown.length - i) + (parentRing === ring ? 0.16 : 0));
      return { name, ring: parentRing, ...polar(RING_RADIUS[parentRing], angle + bend) };
    });
    return {
      row,
      folderIds: order.map((i) => sources[i].id),
      origins: order.map((i) => sources[i].at),
      ring,
      angle,
      via,
      nodes,
      skipped: via.length - shown.length,
      lit: isLit,
      ...polar(RING_RADIUS[ring], angle),
    };
  });

  const vulnerable = new Set(groups.keys());
  const known = sources.every((src) => src.installed !== null);
  // A package installed in several projects is one dot, on the ring where it sits shallowest.
  const unique = new Map<string, InstalledPackage>();
  for (const src of sources) {
    for (const p of src.installed ?? []) {
      const k = `${p.ecosystem}|${p.name}@${p.version}`;
      const had = unique.get(k);
      if (!had || closeness(p) < closeness(had)) unique.set(k, p);
    }
  }
  const counts = known ? (Object.fromEntries(RINGS.map((r) => [r, 0])) as Record<Ring, number>) : null;
  const perRing = new Map<Ring, [string, InstalledPackage][]>(RINGS.map((r) => [r, []]));
  for (const [k, p] of unique) {
    const ring = ringOf(p);
    if (counts) counts[ring]++;
    if (!vulnerable.has(`${p.ecosystem}|${p.name}`)) perRing.get(ring)?.push([k, p]);
  }
  const total = sum([...perRing.values()].map((l) => l.length));
  const dots = RINGS.flatMap((ring) => {
    const list = perRing.get(ring) ?? [];
    const keep = total <= maxDots ? list.length : Math.ceil((list.length / total) * maxDots);
    return list
      .map(([k]) => k)
      .sort((a, b) => hash(a) - hash(b))
      .slice(0, keep)
      .map((k): RingDot => ({ key: k, ring, ...polar(RING_RADIUS[ring] + (unit(`r${k}`) - 0.5) * 1.6 * BAND, unit(k) * TAU) }));
  });

  const vulnerableCount = Object.fromEntries(RINGS.map((r) => [r, findings.filter((f) => f.ring === r).length])) as Record<Ring, number>;
  return { dots, findings, counts, vulnerable: vulnerableCount };
}

/** The worst severity among `rows`, which colours a project's emblem, or undefined when there are none. */
export function worstSeverity(rows: PackageRow[]): Severity | undefined {
  return SEVERITY_ORDER.find((s) => rows.some((r) => r.severity === s));
}

/** Orders findings for the list: lit ones first, then act-now, then by severity and name. */
export function byUrgency(a: RingFinding, b: RingFinding): number {
  const rank = (f: RingFinding) => (f.lit ? 0 : 100) + (f.row.tier === "act" ? 0 : 10) + SEVERITY_ORDER.indexOf(f.row.severity);
  return rank(a) - rank(b) || a.row.name.localeCompare(b.row.name);
}

/** The points of an arc of the circle at `radius`, from `from` to `to` (radians), as an SVG path. */
export function arcPath(radius: number, from: number, to: number): string {
  const a = polar(radius, from);
  const b = polar(radius, to);
  const large = to - from > Math.PI ? 1 : 0;
  return `M ${round(a.x)} ${round(a.y)} A ${radius} ${radius} 0 ${large} 1 ${round(b.x)} ${round(b.y)}`;
}

/** Rounds a coordinate for SVG, so the markup stays small. */
export const round = (n: number): number => Math.round(n * 10000) / 10000;

const closeness = (p: InstalledPackage) => (p.direct ? 0 : 1 + p.via.length) + (p.dev ? 100 : 0);
/** How close a finding's package sits to one project; one the lockfile does not list counts by the row's flags. */
const depthRank = (e: { row: PackageRow; own?: InstalledPackage }) => (e.own ? closeness(e.own) : e.row.dev ? 100 : e.row.direct ? 0 : 1);
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** Pushes neighbours apart until no two are closer than MIN_GAP, keeping their order round the circle. */
function spread<T extends { angle: number }>(items: T[]): T[] {
  const n = items.length;
  if (n < 2) return items;
  const gap = Math.min(MIN_GAP, TAU / n);
  const angles = items.map((i) => i.angle);
  for (let pass = 0; pass < 60; pass++) {
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const ahead = angles[next] + (next === 0 ? TAU : 0);
      const short = gap - (ahead - angles[i]);
      if (short > 0) {
        angles[i] -= short / 2;
        angles[next] += short / 2;
      }
    }
  }
  return items.map((item, i) => ({ ...item, angle: ((angles[i] % TAU) + TAU) % TAU }));
}
