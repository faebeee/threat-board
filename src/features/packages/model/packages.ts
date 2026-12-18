import type { Finding, PackageRow, Reach, Severity, Tier } from "@/shared/api";
import { ago } from "@/shared/lib/format";
import { SEVERITY_LABEL } from "@/shared/lib/severity";
import { MACHINE_ID } from "@/shared/lib/folders";
import type { TriageReason } from "@/shared/lib/triage";

/** The relevance groups of the vulnerability table, in the order they are shown (README "How findings are ranked"). */
export const TIERS: { id: Tier; label: string; hint: string }[] = [
  { id: "act", label: "Act now", hint: "Exploited, malicious, or critical in code you use" },
  { id: "used", label: "In your code", hint: "Packages you import or depend on directly" },
  { id: "indirect", label: "Indirect", hint: "Only needed by another dependency" },
  { id: "dev", label: "Dev only", hint: "Not part of what you ship, or only a maintenance notice" },
  { id: "dismissed", label: "Dismissed", hint: "Advisories you set aside, with your reason" },
];

export const tierLabel = (tier: Tier): string => TIERS.find((t) => t.id === tier)?.label ?? tier;

/**
 * Why an advisory may be set aside, what that means in a VEX document, and when to look again by default.
 * The reason is kept, so the list stays explainable later.
 */
export const DISMISS_REASONS: TriageReason[] = [
  { label: "Our code doesn't reach it", status: "not_reachable", reviewDays: 90 },
  { label: "Already mitigated", status: "mitigated", reviewDays: 180 },
  { label: "Fix planned", status: "planned", reviewDays: 30 },
  { label: "Accepted risk", status: "accepted", reviewDays: 90 },
  { label: "Wrong match", status: "wrong_match", reviewDays: 0 },
];

export const ACTIONS_ECOSYSTEM = "GitHub Actions";

/** A malicious package has to go, but a compromised action has clean versions to move to. */
export const mustRemove = (row: PackageRow): boolean => row.malware && (row.ecosystem !== ACTIONS_ECOSYSTEM || !row.fix);

/** Installed versions without repeats, in lockfile order. */
export const versionsOf = (row: PackageRow): string[] => [...new Set(row.installs.map((i) => i.version))];

export const lockfilesOf = (row: PackageRow): string[] => [...new Set(row.installs.map((i) => i.lockfile))];

export const openAdvisories = (row: PackageRow): Finding[] => row.advisories.filter((a) => !a.dismissed);

/** The advisory that represents the row in tables: the first open one, else the first at all. */
export const leadAdvisory = (row: PackageRow): Finding | undefined => openAdvisories(row)[0] ?? row.advisories[0];

/** What the user should do, in a few words: "Update next to 14.2.25". */
export function actionTitle(row: PackageRow): string {
  if (mustRemove(row)) return `Remove ${row.name}`;
  return row.fix ? `Update ${row.name} to ${row.fix}` : `Review ${row.name}`;
}

/** The package-manager command that applies a fix, when one makes sense to copy. */
export function fixCommand(row: PackageRow): string | null {
  if (!row.fix || row.malware || !row.direct) return null;
  const lock = row.installs[0]?.lockfile ?? "";
  if (row.folderId === MACHINE_ID) return machineCommand(row.ecosystem, row.name, row.fix, lock);
  const file = lock.split("/").pop() ?? "";
  const dir = lock.includes("/") ? lock.slice(0, lock.lastIndexOf("/")) : "";
  const at = dir ? `cd ${dir} && ` : "";
  const v = row.fix;
  switch (row.ecosystem) {
    case "npm":
      if (file === "pnpm-lock.yaml") return `${at}pnpm add ${row.name}@${v}`;
      if (file === "yarn.lock") return `${at}yarn add ${row.name}@${v}`;
      if (file === "bun.lock") return `${at}bun add ${row.name}@${v}`;
      return `${at}npm install ${row.name}@${v}`;
    case "PyPI":
      if (file === "uv.lock") return `${at}uv add "${row.name}>=${v}"`;
      if (file === "poetry.lock") return `${at}poetry add "${row.name}>=${v}"`;
      return `${at}pip install "${row.name}>=${v}"`;
    case "crates.io":
      return `${at}cargo update -p ${row.name} --precise ${v}`;
    case "Go":
      return `${at}go get ${row.name}@${v.startsWith("v") ? v : `v${v}`}`;
    case "RubyGems":
      return `${at}bundle update ${row.name}`;
    case "Packagist":
      return `${at}composer update ${row.name}`;
    default:
      return null;
  }
}

/** How to update a tool installed on this computer, outside any project; `place` is where it was found. */
function machineCommand(ecosystem: string, name: string, version: string, place: string): string | null {
  if (place.endsWith(".json")) return null; // An MCP server: its version is set in that file.
  if (ecosystem === "npm") return `npm install -g ${name}@${version}`;
  if (ecosystem === "crates.io") return `cargo install ${name} --version ${version}`;
  if (ecosystem === "PyPI") return place.includes("/uv/") ? `uv tool upgrade ${name}` : `pipx upgrade ${name}`;
  return null;
}

/** The finding the board puts first: something to act on, else the first serious one. */
export function topAction(open: PackageRow[]): PackageRow | undefined {
  return open.find((p) => p.tier === "act") ?? open.find((p) => p.severity === "critical" || p.severity === "high");
}

/** "High 7.2 · 21% chance of exploitation within 30 days · fixed in 4.17.21 · published 3 days ago" */
export function advisoryFacts(a: Finding): string {
  return [
    a.informational ? "Notice" : `${SEVERITY_LABEL[a.severity]}${a.score ? ` ${a.score.toFixed(1)}` : ""}`,
    a.epss != null && `${a.epss < 0.01 ? "under 1" : Math.round(a.epss * 100)}% chance of exploitation within 30 days`,
    a.fix && `fixed in ${a.fix}`,
    a.published && `published ${ago(a.published)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What the search for the advisory's affected functions found, as one sentence; null when nothing was searched. */
export function reachText(reach: Reach | null): string | null {
  if (!reach) return null;
  const names = (list: string[]) => [...new Set(list)].join(", ");
  if (reach.calls.length) return `Your code calls ${names(reach.calls.map((c) => c.symbol))}, which this advisory names as affected:`;
  return `Your code imports it, but none of its files names the affected functions (${names(reach.symbols)}). A call through another package would not show here.`;
}

export type TierFilter = Tier | "all";

/** Rows for a relevance tab, an optional severity and a search over names, ids and summaries. */
export function filterPackages(rows: PackageRow[], tier: TierFilter, severity: Severity | null, query: string): PackageRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter(
    (p) =>
      (tier === "all" ? p.tier !== "dismissed" : p.tier === tier) &&
      (!severity || p.severity === severity) &&
      (!q || p.name.toLowerCase().includes(q) || p.advisories.some((a) => `${a.id} ${a.cve} ${a.summary}`.toLowerCase().includes(q))),
  );
}

/** How many rows a relevance tab holds. "all" leaves out dismissed rows. */
export const countTier = (rows: PackageRow[], tier: TierFilter): number =>
  rows.filter((p) => (tier === "all" ? p.tier !== "dismissed" : p.tier === tier)).length;
