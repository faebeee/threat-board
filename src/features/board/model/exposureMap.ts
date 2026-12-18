/**
 * The exposure map (DESIGN_SPEC.md §16.5) as plain data. The projects sit in the middle as hubs; their installed
 * packages fan out around them as dots, and each open finding is a lit dot linked to its project. The farther out a
 * dot sits, the deeper the dependency. Coordinates are in a fixed 760 × 520 view box.
 */
import type { Folder, MachineSummary, PackageRow, Severity } from "@/shared/api";
import { MACHINE_ID } from "@/shared/lib/folders";

/** The map's view box: its height is fixed, and its width follows the shape of the card (760 until measured). */
export const MAP_SIZE = { width: 760, height: 520 } as const;

/** Rings around the hubs, by distance from the centre. */
export const RINGS = { core: 118, direct: 165, indirect: 215, deep: 250 } as const;

/** How far a hub sits from the centre, and how far apart two lit dots must stay. */
const HUB_OFFSET = 80;
/** Above this many projects the map is crowded: shared lines and details wait for the pointer (DESIGN_SPEC.md §16.5). */
export const CROWDED = 4;

/** How far the hubs sit from the centre: farther with more projects, out to the core ring, so neighbours keep apart. */
export function hubOffset(projects: number): number {
  return projects <= CROWDED ? HUB_OFFSET : Math.min(RINGS.core, HUB_OFFSET + (projects - CROWDED) * 8);
}
const MIN_GAP = 30;

export interface Point {
  x: number;
  y: number;
}

export interface Hub extends Point {
  folderId: string;
  name: string;
  /** Radius of the hub's circle; grows with the number of packages. */
  r: number;
  /** Direction from the centre, in degrees (0 is right, 90 is down). */
  angle: number;
  packages: number;
  /** "1 crit · 2 high", or "no findings". */
  findings: string;
  /** The most severe open finding, or null when there is none. */
  worst: Severity | null;
}

export interface MapDot extends Point {
  folderId: string;
  /** Seconds of delay for dots that slowly fade in and out, or null for steady ones. */
  twinkle: number | null;
  /** A faint thread is drawn from the dot to its project. */
  linked: boolean;
}

export interface MapFinding extends Point {
  /** The package name, which is also the dot's label. */
  name: string;
  /** Every finding this dot stands for: one per project the package is vulnerable in, most urgent first. */
  keys: string[];
  folderIds: string[];
  severity: Severity;
  /** Pulses: at least one of its findings needs action now. */
  act: boolean;
}

/** What the map needs of a project, or of this computer drawn as one. */
export type MapProject = Pick<Folder, "id" | "name" | "packageCount">;

/** The projects, plus this computer when its check found globally installed tools. */
export function mapProjects(folders: Folder[], machine: MachineSummary, checked: boolean): MapProject[] {
  return checked && machine.scanned > 0 && machine.tools > 0 ? [...folders, { id: MACHINE_ID, name: "This computer", packageCount: machine.tools }] : folders;
}

export interface ExposureMap {
  centre: Point;
  /** More than `CROWDED` projects: the map shows less until you point at something. */
  crowded: boolean;
  /** How much wider than tall the map is drawn, to use the room of a wide card: rings become ellipses. */
  stretch: number;
  hubs: Hub[];
  dots: MapDot[];
  findings: MapFinding[];
}

/** A stable 32-bit hash, so the same package always lands on the same spot. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** A small seeded random number generator (mulberry32): the same seed gives the same map every time. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The point at `angle` degrees and distance `r` from `centre`, with horizontal distances times `stretch`. */
export function polar(centre: Point, angle: number, r: number, stretch = 1): Point {
  const t = (angle * Math.PI) / 180;
  return { x: centre.x + r * Math.cos(t) * stretch, y: centre.y + r * Math.sin(t) };
}

/** The average of directions in degrees, so 350° and 10° average to 0°, not 180°. */
export function meanAngle(angles: number[]): number {
  const x = angles.reduce((s, a) => s + Math.cos((a * Math.PI) / 180), 0);
  const y = angles.reduce((s, a) => s + Math.sin((a * Math.PI) / 180), 0);
  // Directions that cancel out (two projects facing each other) get the one halfway round instead.
  if (Math.hypot(x, y) < 1e-6) return angles[0] + 90;
  return (Math.atan2(y, x) * 180) / Math.PI;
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

/** Orders findings most urgent first: act-now before the rest, then by severity. */
export const urgencyRank = (row: PackageRow): number => (row.tier === "act" ? 0 : 10) + ORDER.indexOf(row.severity);

/** Which findings the map lights (DESIGN_SPEC.md §16.5 "Filter"). */
export type MapFilter = "vulnerable" | "act" | "new";

/** Whether a finding is lit under the filter; `newKeys` are the findings new since the board was last marked as seen. */
export function litBy(filter: MapFilter, newKeys: ReadonlySet<string>): (row: PackageRow) => boolean {
  if (filter === "act") return (row) => row.tier === "act";
  if (filter === "new") return (row) => newKeys.has(row.key);
  return () => true;
}

export interface MapOptions {
  /** Width of the view box, so the map fills a card of any shape. */
  width?: number;
  /** The map is laid out left of this x, to keep the right part free for callout cards. */
  free?: number;
  /** At most this many package dots in all. */
  maxDots?: number;
  /** Which open findings get a lit dot; the rest stay healthy dots. All of them when left out. */
  lit?: (row: PackageRow) => boolean;
}

/**
 * Lays out the map: one hub per project around the centre, its packages fanned out in its own sector, and a lit dot
 * for each open finding. A package vulnerable in several projects is one dot between them, linked to each.
 */
export function buildMap(
  folders: MapProject[],
  packages: PackageRow[],
  { width = MAP_SIZE.width, free = width, maxDots = 420, lit = () => true }: MapOptions = {},
): ExposureMap {
  // With callouts the centre sits a little right of the free part's middle: the cards are shorter than the map.
  const centre = { x: free < width ? Math.min(free / 2 + 30, width / 2) : width / 2, y: MAP_SIZE.height / 2 };
  // Spread out sideways as far as the free room allows, up to 1.6 times as wide as tall.
  const stretch = Math.max(1, Math.min(1.6, (Math.min(centre.x, free - centre.x + 30) - 16) / RINGS.deep));
  const at = (angle: number, r: number) => polar(centre, angle, r, stretch);
  const n = folders.length;
  // Projects face out diagonally, so four of them fill the four corners.
  const start = n === 2 ? -180 : -135;
  const sector = n <= 1 ? 360 : Math.min(110, 360 / n);
  const open = packages.filter((p) => p.tier !== "dismissed");

  const hubs: Hub[] = folders.map((f, i) => {
    const angle = n <= 1 ? -90 : start + (360 / n) * i;
    const rows = open.filter((p) => p.folderId === f.id);
    const place = n <= 1 ? centre : at(angle, hubOffset(n));
    return {
      ...place,
      folderId: f.id,
      name: f.name,
      r: Math.min(n > CROWDED ? 18 : 26, 10 + Math.sqrt(f.packageCount) / 4.5),
      angle,
      packages: f.packageCount,
      findings: findingsLine(rows),
      worst: ORDER.find((s) => rows.some((r) => r.severity === s)) ?? null,
    };
  });

  const total = folders.reduce((s, f) => s + f.packageCount, 0) || 1;
  const dots: MapDot[] = [];
  for (const hub of hubs) {
    const random = seeded(hash(hub.folderId));
    const count = Math.max(10, Math.round((maxDots * hub.packages) / total));
    for (let i = 0; i < count; i++) {
      // More dots in the middle distances than at the edge, like a real dependency tree.
      const r = RINGS.core + 18 + (RINGS.deep - RINGS.core - 20) * Math.sqrt(random() * random());
      const p = at(hub.angle + (random() - 0.5) * sector * 0.85, r);
      if (p.x < 6 || p.x > width - 6 || p.y < 6 || p.y > MAP_SIZE.height - 6) continue;
      dots.push({ ...p, folderId: hub.folderId, twinkle: i % 9 === 0 ? Math.round(random() * 50) / 10 : null, linked: i % 4 === 0 });
    }
  }

  const byName = new Map<string, PackageRow[]>();
  for (const row of open.filter(lit).sort((a, b) => urgencyRank(a) - urgencyRank(b))) byName.set(row.name, [...(byName.get(row.name) ?? []), row]);
  const findings: MapFinding[] = [];
  for (const [name, rows] of byName) {
    const own = hubs.filter((h) => rows.some((r) => r.folderId === h.folderId));
    if (!own.length) continue;
    const shared = own.length > 1;
    const spread = shared ? 0 : ((hash(name) % 1000) / 1000 - 0.5) * sector * 0.85;
    const direct = rows.some((r) => r.direct);
    const depth = direct ? RINGS.direct : RINGS.indirect;
    const r = depth + ((hash(`${name}#r`) % 1000) / 1000 - 0.5) * 34;
    // Step round the ring until the dot is clear of the ones placed before it, so labels don't pile up.
    const base = meanAngle(own.map((h) => h.angle)) + spread;
    // A dot's label runs to its side, so dots on about the same line need room for a name between them.
    const crowded = (p: Point) => findings.some((f) => Math.hypot(f.x - p.x, f.y - p.y) < MIN_GAP || (Math.abs(f.y - p.y) < 16 && Math.abs(f.x - p.x) < 110));
    let spot = at(base, r);
    for (let step = 1; step <= 16 && crowded(spot); step++) spot = at(base + (step % 2 ? 1 : -1) * Math.ceil(step / 2) * 7, r + (step % 3) * 12);
    findings.push({
      ...spot,
      name,
      keys: rows.map((x) => x.key),
      folderIds: own.map((h) => h.folderId),
      severity: ORDER.find((s) => rows.some((x) => x.severity === s)) ?? "unknown",
      act: rows.some((x) => x.tier === "act"),
    });
  }
  return { centre, crowded: n > CROWDED, stretch, hubs, dots, findings };
}
