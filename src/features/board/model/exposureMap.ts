/**
 * What the exposure globe (DESIGN_SPEC.md §16.5) takes from the board: the projects it shows, which findings it
 * lights, and stable random numbers so its layout is the same every time. The layout itself is in globe.ts.
 */
import type { Folder, MachineSummary, PackageRow, Severity } from "@/shared/api";
import { MACHINE_ID } from "@/shared/lib/folders";

/** What the map needs of a project, or of this computer drawn as one. */
export type MapProject = Pick<Folder, "id" | "name" | "packageCount">;

/** The projects, plus this computer when its check found globally installed tools. */
export function mapProjects(folders: Folder[], machine: MachineSummary, checked: boolean): MapProject[] {
  return checked && machine.scanned > 0 && machine.tools > 0 ? [...folders, { id: MACHINE_ID, name: "This computer", packageCount: machine.tools }] : folders;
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

/**
 * A stable number from 0 up to 1 for `text`. Texts that are nearly the same, such as `a#x` and `a#y`, get unrelated
 * numbers: `hash` alone keeps them close together, so the result is mixed once more (murmur3's last step).
 */
export function unit(text: string): number {
  let h = hash(text);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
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
