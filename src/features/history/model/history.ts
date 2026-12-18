import type { ExposureHit, ExposureQuery } from "@/shared/api";
import { day, plural } from "@/shared/lib/format";

/** Ecosystems a search can be narrowed to, as the backend names them. */
export const ECOSYSTEMS = ["npm", "PyPI", "crates.io", "Go", "RubyGems", "Packagist", "Maven", "NuGet"];

/** What the search form holds. Dates are `yyyy-mm-dd` as date inputs give them, or empty. */
export interface ExposureForm {
  name: string;
  ecosystem: string;
  versions: string;
  from: string;
  to: string;
}

export const EMPTY_FORM: ExposureForm = { name: "", ecosystem: "", versions: "", from: "", to: "" };

/** Unix seconds of the start of a local day, or of its last second with `end`; null for an empty field. */
export function dateToSeconds(value: string, end = false): number | null {
  if (!value) return null;
  const start = new Date(`${value}T00:00:00`).getTime() / 1000;
  if (Number.isNaN(start)) return null;
  return end ? start + 86399 : start;
}

/** The query for the backend. The end date counts as a whole day. */
export const toQuery = (form: ExposureForm): ExposureQuery => ({
  name: form.name.trim(),
  ecosystem: form.ecosystem,
  versions: form.versions.trim(),
  from: dateToSeconds(form.from),
  to: dateToSeconds(form.to, true),
});

/** When a version was in the lockfile: "Mar 3, 2026 to Mar 9, 2026", "Since Mar 3, 2026", or a change not committed yet. */
export function describeSpan(hit: ExposureHit): string {
  if (hit.from === 0) return "Now, in a change not committed yet";
  if (hit.until === 0) return `Since ${day(hit.from)}, still there`;
  return `${day(hit.from)} to ${day(hit.until)}`;
}

/** One sentence on the result, such as "Found in 2 projects, and still installed in 1". */
export function summarize(hits: ExposureHit[], searched: number): string {
  if (hits.length === 0) return `Not found in the lockfiles of ${plural(searched, "project")}, as far back as their history goes.`;
  const projects = new Set(hits.map((h) => h.folderId)).size;
  const now = new Set(hits.filter((h) => h.until === 0).map((h) => h.folderId)).size;
  return `Found in ${plural(projects, "project")}${now ? `, and still installed in ${now}` : ""}.`;
}
