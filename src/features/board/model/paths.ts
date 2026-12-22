/**
 * Dependency paths (DESIGN_SPEC.md §16.13): the project's findings as rows read from left to right, one column per
 * depth, each with the packages that pull it in; and the dots that show how many packages sit at each depth. It takes
 * the rings' layout, so the depth of each package and its chain are worked out once.
 */
import type { PackageRow, Severity } from "@/shared/api";
import { findingLabel } from "./cloud";
import { topScore } from "./projects";
import type { Ring, RingFinding } from "./rings";

/** A package on the way to a finding, in the column of its depth. */
export interface PathStep {
  name: string;
  ring: Ring;
}

/** One finding as a row of the paths. */
export interface PathRow {
  row: PackageRow;
  /** The column its package sits in. */
  ring: Ring;
  steps: PathStep[];
  /** Lit by the filter. */
  lit: boolean;
  /** Its highest CVSS score, or null when no advisory has one. */
  score: number | null;
  /** The finding and how it gets in, in words. */
  label: string;
}

/**
 * The findings as rows, in the order given. The first package of a chain stands under Direct and the second under
 * Indirect; the rest of a longer chain is one step under Deep, and the chain of a development-only finding is one
 * step under Development only.
 */
export function buildPaths(findings: RingFinding[]): PathRow[] {
  return findings.map(({ row, ring, via, lit }) => ({ row, ring, steps: stepsOf(ring, via), lit, score: topScore(row), label: findingLabel(row, via) }));
}

function stepsOf(ring: Ring, via: string[]): PathStep[] {
  if (ring === "dev") return via.length ? [{ name: shorten(via), ring }] : [];
  const steps: PathStep[] = via.slice(0, 2).map((name, i) => ({ name, ring: i === 0 ? "direct" : "indirect" }));
  if (via.length > 2) steps.push({ name: shorten(via.slice(2)), ring: "deep" });
  return steps;
}

/** Several packages as one step: the first, and how many more follow. */
const shorten = (names: string[]) => (names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0]);

/** How many dots stand side by side in a column. */
export const DOTS_WIDE = 27;
/** How many rows of dots a column can hold. */
export const DOTS_HIGH = 20;

/** How many packages one dot stands for, so the largest depth still fits its column: 1, 2, 5, 10, 20, 50, … */
export function packagesPerDot(counts: Record<Ring, number>): number {
  const need = Math.max(...Object.values(counts)) / (DOTS_WIDE * DOTS_HIGH);
  for (let step = 1; ; step *= 10) {
    for (const k of [1, 2, 5]) if (need <= k * step) return k * step;
  }
}

/** A coloured dot: a vulnerable package. */
export interface VulnerableDot {
  x: number;
  y: number;
  level: Severity;
}

/** The dots of one depth: its vulnerable packages first, one dot each, then the others as one SVG path. */
export function dotGrid(count: number, levels: Severity[], perDot: number): { vulnerable: VulnerableDot[]; path: string; rows: number } {
  const at = (i: number) => ({ x: (i % DOTS_WIDE) + 0.5, y: Math.floor(i / DOTS_WIDE) + 0.5 });
  const plain = Math.ceil(Math.max(0, count - levels.length) / perDot);
  const path = Array.from({ length: plain }, (_, i) => {
    const p = at(levels.length + i);
    return `M${p.x} ${p.y}h0`;
  }).join("");
  return { vulnerable: levels.map((level, i) => ({ ...at(i), level })), path, rows: Math.ceil((levels.length + plain) / DOTS_WIDE) };
}
