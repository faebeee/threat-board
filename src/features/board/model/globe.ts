/**
 * The exposure globe (DESIGN_SPEC.md §16.5) as plain data. Every project holds a region of the globe; its installed
 * packages spread out from it, and the farther a package sits from its project, the deeper the dependency: direct
 * ones close by, indirect ones farther, development-only ones at the edge. Each open finding is a lit dot. Focused on
 * one project, the globe holds only that project, at the front, with its packages wrapped round the whole sphere.
 */
import type { InstalledPackage, Inventory, PackageRow, Severity } from "@/shared/api";
import { MACHINE_ID } from "@/shared/lib/folders";
import { findingsLine, hash, seeded, urgencyRank, type MapProject } from "./exposureMap";
import { angleBetween, fibonacci, FRONT, normalize, offset, slerp, type Vec3 } from "./sphere";

/** How deep a package sits: what its project declares or imports, what those pull in, and what only builds it. */
export type Depth = "direct" | "indirect" | "dev";

/** Where each depth sits, as fractions of a project's region, from its centre outwards. */
export const BANDS: Record<Depth, readonly [number, number]> = { direct: [0.16, 0.42], indirect: [0.42, 0.74], dev: [0.74, 1] };

/** Above this many projects the globe is crowded: shared links wait until you point at their finding. */
export const CROWDED = 4;

/** The size of a project's region on the globe when it is the only one there, in radians from its centre. */
export const FOCUS_CAP = 1.95;

export interface GlobeProject {
  id: string;
  name: string;
  /** Two letters for its emblem: "AW" for acme-web. */
  monogram: string;
  /** This computer, drawn with a screen in place of letters. */
  machine: boolean;
  packages: number;
  /** "1 crit · 2 high", or "no findings". */
  findings: string;
  worst: Severity | null;
  at: Vec3;
  /** How far its region reaches, in radians. */
  cap: number;
}

export interface GlobeDot {
  /** `folderId|ecosystem|name|version`, or `folderId#n` for a stand-in before the packages are known. */
  key: string;
  folderId: string;
  /** Empty for a stand-in. */
  name: string;
  version: string;
  depth: Depth;
  at: Vec3;
}

export interface GlobeFinding {
  /** The package name, which is also its label. */
  name: string;
  /** Every finding it stands for, one per project, most urgent first. */
  keys: string[];
  folderIds: string[];
  severity: Severity;
  /** At least one of its findings needs action now: it pulses. */
  act: boolean;
  at: Vec3;
}

/** A circle round a project at one depth, with its name. */
export interface GlobeRing {
  key: string;
  centre: Vec3;
  /** Its radius, as an angle from the centre. */
  angle: number;
  label: string;
}

export interface Globe {
  /** The project the globe is focused on, or null for all of them. */
  focus: string | null;
  /** The direction the camera faces when the globe is shown. */
  front: Vec3;
  projects: GlobeProject[];
  dots: GlobeDot[];
  findings: GlobeFinding[];
  rings: GlobeRing[];
}

export interface GlobeInput {
  projects: MapProject[];
  packages: PackageRow[];
  /** The installed packages, once loaded; until then stand-in dots show how many there are. */
  inventory: Inventory[] | null;
  /** Which open findings are lit. */
  lit: (row: PackageRow) => boolean;
  /** The project to focus on, or null for all of them. */
  focus: string | null;
  /** At most this many package dots. */
  maxDots?: number;
}

/** Two letters for a project's emblem: the first letters of its first two words, or its first two letters. */
export function monogram(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

/** How deep an installed package sits. Imported ones count as direct: the code uses them. */
export const depthOf = (p: Pick<InstalledPackage, "direct" | "dev" | "imported">): Depth =>
  p.dev && !p.imported ? "dev" : p.direct || p.imported ? "direct" : "indirect";

/** Where the projects sit: a few round the front, so all of them show at first; many spread over the whole globe. */
export function projectSpots(n: number): Vec3[] {
  if (n <= 1) return [FRONT];
  if (n > 6) return Array.from({ length: n }, (_, i) => fibonacci(i, n));
  const distance = 0.35 + 0.12 * n;
  return Array.from({ length: n }, (_, i) => offset(FRONT, distance, -Math.PI * 0.75 + (2 * Math.PI * i) / n));
}

/** How far each region reaches: about half way to the nearest neighbour, bigger for projects with more packages. */
function caps(spots: Vec3[], packages: number[]): number[] {
  if (spots.length <= 1) return [FOCUS_CAP];
  const total = packages.reduce((s, p) => s + p, 0) || 1;
  return spots.map((p, i) => {
    const nearest = Math.min(...spots.filter((_, j) => j !== i).map((q) => angleBetween(p, q)));
    return Math.max(0.12, Math.min(0.48 * nearest, 0.22 + 0.9 * Math.sqrt(packages[i] / total)));
  });
}

const ORDER: Severity[] = ["critical", "high", "moderate", "low", "unknown"];

/** A fraction of the way through a depth band, closer to its inner edge more often, as in a real dependency tree. */
function inBand(depth: Depth, random: () => number): number {
  const [a, b] = BANDS[depth];
  return a + (b - a) * Math.sqrt(random() * random() + 0.02 * random());
}

/** The dots of one project: its installed packages, at most `budget`, direct ones always first. */
function projectDots(p: GlobeProject, installed: InstalledPackage[] | null, budget: number): GlobeDot[] {
  const dots: GlobeDot[] = [];
  if (!installed) {
    const random = seeded(hash(p.id));
    const count = Math.min(budget, p.packages);
    for (let i = 0; i < count; i++) {
      const r = random();
      const depth: Depth = r < 0.3 ? "direct" : r < 0.85 ? "indirect" : "dev";
      dots.push({ key: `${p.id}#${i}`, folderId: p.id, name: "", version: "", depth, at: offset(p.at, p.cap * inBand(depth, random), random() * 2 * Math.PI) });
    }
    return dots;
  }
  // Past the budget, every k-th package stays, so the globe still shows how they are spread.
  const direct = installed.filter((x) => depthOf(x) === "direct");
  const rest = installed.filter((x) => depthOf(x) !== "direct");
  const room = Math.max(0, budget - direct.length);
  const step = rest.length > room ? rest.length / Math.max(1, room) : 1;
  const kept = [...direct.slice(0, budget), ...(room ? rest.filter((_, i) => Math.floor(i % step) === 0).slice(0, room) : [])];
  for (const x of kept) {
    const key = `${p.id}|${x.ecosystem}|${x.name}|${x.version}`;
    const random = seeded(hash(key));
    const depth = depthOf(x);
    dots.push({ key, folderId: p.id, name: x.name, version: x.version, depth, at: offset(p.at, p.cap * inBand(depth, random), random() * 2 * Math.PI) });
  }
  return dots;
}

/**
 * Lays out the globe: every project in its own region with its packages, and a lit dot for every open finding, on
 * its package's dot where that is shown. A package vulnerable in several projects is one dot between them. Focused
 * on one project, only that one is there, at the front, its regions marked by rings. Placement is seeded by names,
 * so the globe looks the same every time and dots keep their place between the two views.
 */
export function buildGlobe({ projects, packages, inventory, lit, focus, maxDots = 3000 }: GlobeInput): Globe {
  const focused = focus ? projects.find((p) => p.id === focus) : undefined;
  const shown = focused ? [focused] : projects;
  const open = packages.filter((p) => p.tier !== "dismissed");
  const spots = projectSpots(shown.length);
  const regions = caps(
    spots,
    shown.map((p) => p.packageCount),
  );
  const globeProjects: GlobeProject[] = shown.map((p, i) => {
    const rows = open.filter((r) => r.folderId === p.id);
    return {
      id: p.id,
      name: p.name,
      monogram: monogram(p.name),
      machine: p.id === MACHINE_ID,
      packages: p.packageCount,
      findings: findingsLine(rows),
      worst: ORDER.find((s) => rows.some((r) => r.severity === s)) ?? null,
      at: spots[i],
      cap: regions[i],
    };
  });

  const total = shown.reduce((s, p) => s + p.packageCount, 0) || 1;
  const dots = globeProjects.flatMap((p) => {
    const installed = inventory ? (inventory.find((x) => x.folderId === p.id)?.packages ?? []) : null;
    return projectDots(p, installed, Math.max(12, Math.round((maxDots * p.packages) / total)));
  });
  const dotAt = new Map(dots.map((d) => [d.key, d.at]));

  const byName = new Map<string, PackageRow[]>();
  for (const row of open.filter(lit).sort((a, b) => urgencyRank(a) - urgencyRank(b))) byName.set(row.name, [...(byName.get(row.name) ?? []), row]);
  const findings: GlobeFinding[] = [];
  for (const [name, rows] of byName) {
    const own = globeProjects.filter((p) => rows.some((r) => r.folderId === p.id));
    if (!own.length) continue;
    const random = seeded(hash(name));
    let at: Vec3;
    if (own.length > 1) {
      // Between the projects that share it, a little off the middle, so two shared ones don't sit on each other.
      const middle = normalize(own.reduce((s, p) => ({ x: s.x + p.at.x, y: s.y + p.at.y, z: s.z + p.at.z }), { x: 0, y: 0, z: 0 }));
      at = offset(middle, 0.03 + random() * 0.05, random() * 2 * Math.PI);
    } else {
      const row = rows.find((r) => r.folderId === own[0].id) ?? rows[0];
      const version = row.installs[0]?.version ?? "";
      const known = dotAt.get(`${own[0].id}|${row.ecosystem}|${row.name}|${version}`);
      at = known ?? offset(own[0].at, own[0].cap * inBand(row.direct ? "direct" : "indirect", random), random() * 2 * Math.PI);
    }
    findings.push({
      name,
      keys: rows.map((r) => r.key),
      folderIds: [...new Set(rows.map((r) => r.folderId))],
      severity: ORDER.find((s) => rows.some((r) => r.severity === s)) ?? "unknown",
      act: rows.some((r) => r.tier === "act"),
      at,
    });
  }

  const rings: GlobeRing[] = focused
    ? (["direct", "indirect", "dev"] as Depth[]).map((d) => ({
        key: `${focused.id}:${d}`,
        centre: FRONT,
        angle: FOCUS_CAP * BANDS[d][1],
        label: d === "dev" ? "Development only" : d === "direct" ? "Direct" : "Indirect",
      }))
    : globeProjects.length > 1
      ? globeProjects.map((p) => ({ key: `${p.id}:region`, centre: p.at, angle: p.cap, label: "" }))
      : [];
  const front =
    focused || globeProjects.length <= 6 ? FRONT : normalize(spots.reduce((s, p) => ({ x: s.x + p.x, y: s.y + p.y, z: s.z + p.z }), { x: 0, y: 0, z: 0 }));
  return { focus: focused ? focused.id : null, front, projects: globeProjects, dots, findings, rings };
}

/** Something of the globe placed for one frame: where it is and how much of it shows while the globe morphs. */
export interface Placed<T> {
  item: T;
  at: Vec3;
  alpha: number;
}

/**
 * The items of two layouts a fraction `t` of the way from one to the other: an item in both moves along the
 * surface, one that leaves fades out where it was, and one that arrives fades in where it will be.
 */
export function blend<T extends { at: Vec3 }>(from: T[], to: T[], key: (item: T) => string, t: number): Placed<T>[] {
  if (t >= 1) return to.map((item) => ({ item, at: item.at, alpha: 1 }));
  const before = new Map(from.map((item) => [key(item), item]));
  const out: Placed<T>[] = [];
  const kept = new Set<string>();
  for (const item of to) {
    const k = key(item);
    const old = before.get(k);
    if (old) {
      kept.add(k);
      out.push({ item, at: slerp(old.at, item.at, t), alpha: 1 });
    } else out.push({ item, at: item.at, alpha: t });
  }
  for (const [k, item] of before) if (!kept.has(k)) out.push({ item, at: item.at, alpha: 1 - t });
  return out;
}

/** The morph's pace: slow at both ends. */
export const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** What the globe names at a zoom: the closer you look, the more it says (DESIGN_SPEC.md §16.5 "Detail"). */
export interface Detail {
  /** "packages · findings" under each project's name. */
  projectMeta: boolean;
  /** Which findings carry their name. */
  findingLabels: "serious" | "all";
  /** Which package dots carry their name. */
  dotLabels: "none" | "direct" | "all";
  /** Names carry their version. */
  versions: boolean;
  /** Radius of a package dot, in pixels. */
  dotRadius: number;
}

/** Zoom levels at which more detail shows, for the whole globe; a focused globe shows each a little sooner. */
export const DETAIL_AT = { all: 1.6, direct: 3, every: 6, versions: 9 } as const;

export function detail(zoom: number, focused: boolean, projects: number): Detail {
  const z = focused ? zoom * 1.6 : zoom;
  return {
    projectMeta: focused || projects <= 4 || z >= DETAIL_AT.all,
    findingLabels: z >= DETAIL_AT.all ? "all" : "serious",
    dotLabels: z >= DETAIL_AT.every ? "all" : z >= DETAIL_AT.direct ? "direct" : "none",
    versions: z >= DETAIL_AT.versions,
    dotRadius: Math.min(3.2, 1.1 + 0.5 * Math.log2(zoom) + (focused ? 0.3 : 0)),
  };
}

/** A label that wants a place on screen; a higher priority claims its place first. */
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
  priority: number;
}

/**
 * The labels that fit without overlapping, highest priority first, and only inside `width` × `height`. A label may
 * offer other places (`alts`, such as the other side of its dot); the first one that fits is taken.
 */
export function placeLabels<T extends LabelBox & { alts?: Partial<T>[] }>(labels: T[], width: number, height: number, max = 240): T[] {
  const cell = 48;
  const grid = new Map<string, LabelBox[]>();
  const cells = (b: LabelBox) => {
    const out: string[] = [];
    for (let cx = Math.floor(b.x / cell); cx <= Math.floor((b.x + b.w) / cell); cx++)
      for (let cy = Math.floor(b.y / cell); cy <= Math.floor((b.y + b.h) / cell); cy++) out.push(`${cx},${cy}`);
    return out;
  };
  const hits = (a: LabelBox, b: LabelBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const fits = (b: LabelBox) =>
    b.x >= 0 && b.y >= 0 && b.x + b.w <= width && b.y + b.h <= height && !cells(b).some((c) => grid.get(c)?.some((o) => hits(o, b)));
  const kept: T[] = [];
  for (const label of [...labels].sort((a, c) => c.priority - a.priority)) {
    if (kept.length >= max) break;
    const place = [label, ...(label.alts ?? []).map((alt) => ({ ...label, ...alt }))].find(fits);
    if (!place) continue;
    kept.push(place);
    for (const c of cells(place)) grid.set(c, [...(grid.get(c) ?? []), place]);
  }
  return kept;
}

/** Something on screen you can point at. */
export interface Target {
  /** `finding:<name>`, `project:<id>`, `dot:<key>`, `endpoint:<id>` or `service:<id>`. */
  id: string;
  x: number;
  y: number;
  /** How close the pointer must come, in pixels. */
  r: number;
}

/** What is under the pointer: the closest target within its reach, findings before projects before packages. */
export function pick(targets: Target[], x: number, y: number): Target | null {
  const rank = (id: string) => (id.startsWith("finding:") ? 0 : id.startsWith("project:") ? 1 : 2);
  let best: Target | null = null;
  let bestScore = Infinity;
  for (const t of targets) {
    const d = Math.hypot(t.x - x, t.y - y);
    if (d > t.r) continue;
    const score = rank(t.id) * 1000 + d;
    if (score < bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return best;
}
