/**
 * The overview's projects (DESIGN_SPEC.md §16.4): one card per project with its open findings, how their count moved
 * and the one thing to do next, and the vulnerable packages that several projects share, so one update fixes all
 * of them.
 */
import type { Folder, Importance, PackageRow, Severity, Trend } from "@/shared/api";
import { RATED_SEVERITIES } from "@/shared/lib/severity";
import { urgency } from "./actNow";

const ORDER: Severity[] = [...RATED_SEVERITIES, "unknown"];

/** Which projects the overview lists. */
export type ProjectFilter = "all" | "act" | "clear";

/** How the overview orders its projects. */
export type ProjectSort = "risk" | "name" | "packages" | "checked";

export interface ProjectSummary {
  folder: Folder;
  /** Its open findings, most urgent first. */
  open: PackageRow[];
  counts: Record<Severity, number>;
  /** Its worst open severity, or null with nothing open. */
  worst: Severity | null;
  /** The highest CVSS score among the advisories of its most urgent finding. */
  score: number | null;
  /** Findings new since the board was last marked as seen. */
  fresh: number;
  /** The finding to deal with first. */
  next: PackageRow | undefined;
  /** Other projects whose same package the same update fixes. */
  alsoFixes: string[];
  /** Open findings a day for the last two weeks, oldest first; null before the counts are loaded. */
  trend: number[] | null;
  /** Something in it needs action now. */
  act: boolean;
}

/** One vulnerable package that several projects have, and the version that fixes it in all of them. */
export interface SharedFix {
  name: string;
  ecosystem: string;
  severity: Severity;
  /** The lowest version that fixes it everywhere it is installed, or null when some project has no fix yet. */
  fix: string | null;
  folderIds: string[];
  /** Its finding in each project, most urgent first. */
  keys: string[];
  act: boolean;
}

const emptyCounts = (): Record<Severity, number> => ({ critical: 0, high: 0, moderate: 0, low: 0, unknown: 0 });

/** The highest CVSS score among a finding's advisories. */
export function topScore(row: PackageRow): number | null {
  const scores = row.advisories.flatMap((a) => (a.score === null ? [] : [a.score]));
  return scores.length ? Math.max(...scores) : null;
}

const sameFix = (a: PackageRow, b: PackageRow) => a.ecosystem === b.ecosystem && a.name === b.name && a.fix === b.fix;

/** Sums up every project: its open findings by severity, the one to deal with first, and its trend. */
export function summarize(folders: Folder[], packages: PackageRow[], newKeys: ReadonlySet<string>, trends: Trend[] | null): ProjectSummary[] {
  const open = packages.filter((p) => p.tier !== "dismissed").sort((a, b) => urgency(a) - urgency(b));
  return folders.map((folder) => {
    const own = open.filter((p) => p.folderId === folder.id);
    const counts = emptyCounts();
    for (const p of own) counts[p.severity]++;
    const next = own[0];
    const alsoFixes = next ? folders.filter((f) => f.id !== folder.id && open.some((p) => p.folderId === f.id && sameFix(p, next))).map((f) => f.name) : [];
    return {
      folder,
      open: own,
      counts,
      worst: ORDER.find((s) => counts[s] > 0) ?? null,
      score: next ? topScore(next) : null,
      fresh: own.filter((p) => newKeys.has(p.key)).length,
      next,
      alsoFixes,
      trend: trends ? (trends.find((t) => t.folderId === folder.id)?.counts ?? null) : null,
      act: own.some((p) => p.tier === "act"),
    };
  });
}

const IMPORTANCE: Record<Importance, number> = { critical: 0, normal: 1, low: 2 };

/**
 * Most at risk first: one that needs action now, then one with anything open. Within those the project that matters
 * most to the user, then the most urgent finding, then how many are open.
 */
function byRisk(a: ProjectSummary, b: ProjectSummary): number {
  const group = (p: ProjectSummary) => (p.act ? 0 : p.open.length > 0 ? 1 : 2);
  const first = (p: ProjectSummary) => (p.next ? urgency(p.next) : 1000);
  return (
    group(a) - group(b) ||
    IMPORTANCE[a.folder.importance] - IMPORTANCE[b.folder.importance] ||
    first(a) - first(b) ||
    b.open.length - a.open.length ||
    a.folder.name.localeCompare(b.folder.name)
  );
}

const SORTS: Record<ProjectSort, (a: ProjectSummary, b: ProjectSummary) => number> = {
  risk: byRisk,
  name: (a, b) => a.folder.name.localeCompare(b.folder.name),
  packages: (a, b) => b.folder.packageCount - a.folder.packageCount || a.folder.name.localeCompare(b.folder.name),
  checked: (a, b) => b.folder.lastScan - a.folder.lastScan || a.folder.name.localeCompare(b.folder.name),
};

/** The projects a filter keeps, in the chosen order. */
export function arrange(list: ProjectSummary[], filter: ProjectFilter, sort: ProjectSort): ProjectSummary[] {
  const kept = list.filter((p) => (filter === "act" ? p.act : filter === "clear" ? p.open.length === 0 : true));
  return [...kept].sort(SORTS[sort]);
}

/** Compares two versions number by number, so "1.10.0" comes after "1.9.2". */
function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.+-]/);
  const pb = b.split(/[.+-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const [x, y] = [pa[i] ?? "0", pb[i] ?? "0"];
    const d = /^\d+$/.test(x) && /^\d+$/.test(y) ? Number(x) - Number(y) : x.localeCompare(y);
    if (d) return d;
  }
  return 0;
}

/**
 * Vulnerable packages open in more than one project, most urgent first. The fix is the highest of the projects'
 * fixed versions, as that one fixes every project; null when one of them has no fix yet.
 */
export function sharedFixes(packages: PackageRow[]): SharedFix[] {
  const byKey = new Map(packages.map((p) => [p.key, p]));
  const rankOf = (f: SharedFix) => {
    const row = byKey.get(f.keys[0]);
    return row ? urgency(row) : Infinity;
  };
  const groups = new Map<string, PackageRow[]>();
  for (const p of packages.filter((r) => r.tier !== "dismissed")) {
    const key = `${p.ecosystem}|${p.name}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.values()]
    .filter((rows) => new Set(rows.map((r) => r.folderId)).size > 1)
    .map((rows) => {
      const sorted = [...rows].sort((a, b) => urgency(a) - urgency(b));
      const fixes = rows.map((r) => r.fix);
      return {
        name: sorted[0].name,
        ecosystem: sorted[0].ecosystem,
        severity: sorted[0].severity,
        fix: fixes.every((f): f is string => f !== null) ? ([...fixes].sort(compareVersions).pop() ?? null) : null,
        folderIds: [...new Set(sorted.map((r) => r.folderId))],
        keys: sorted.map((r) => r.key),
        act: rows.some((r) => r.tier === "act"),
      };
    })
    .sort((a, b) => rankOf(a) - rankOf(b) || a.name.localeCompare(b.name));
}

/** How the count moved over the last week: "+1 this week", "−2 this week" or "no change this week". */
export function weekChange(counts: number[]): { text: string; tone: "up" | "down" | "flat" } {
  const now = counts[counts.length - 1] ?? 0;
  const then = counts[Math.max(0, counts.length - 8)] ?? now;
  const d = now - then;
  if (d === 0) return { text: "no change this week", tone: "flat" };
  return d > 0 ? { text: `+${d} this week`, tone: "up" } : { text: `−${-d} this week`, tone: "down" };
}

/** The pieces of a bar 100 wide that shows open findings by severity, worst first, with a small gap between them. */
export function severityBar(counts: Record<Severity, number>): { level: Severity; x: number; width: number }[] {
  const total = RATED_SEVERITIES.reduce((n, s) => n + counts[s], 0);
  if (total === 0) return [];
  let x = 0;
  return RATED_SEVERITIES.filter((s) => counts[s] > 0).map((level) => {
    const w = (counts[level] / total) * 100;
    const piece = { level, x: Math.round(x * 10) / 10, width: Math.round(Math.max(0, w - 1) * 10) / 10 };
    x += w;
    return piece;
  });
}
