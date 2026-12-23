import type { CatalogProduct, SoftwareCheck, SoftwareSuggestion, TrackedSoftware } from "@/shared/api";
import { plural } from "@/shared/lib/format";

const CHECKS: Record<SoftwareCheck, string> = {
  news: "news",
  cisa: "CISA",
  feed: "vendor feed",
  osv: "OSV",
  nvd: "NVD",
  support: "support dates",
};

/** "news, CISA and vendor feed": what is watched for tracked software. */
export function describeCoverage(covers: SoftwareCheck[]): string {
  const names = covers.map((c) => CHECKS[c]);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "");
}

/** Software that waits to be connected to a project: it was tracked before projects had their own. */
export const unconnected = (products: TrackedSoftware[]): TrackedSoftware[] => products.filter((p) => p.folderId === "");

/** What to suggest to a project: what its files use, then what is on this computer and tracked nowhere. */
export function suggestionsFor(suggestions: SoftwareSuggestion[], folderId: string): SoftwareSuggestion[] {
  const used = suggestions.filter((s) => s.projects.includes(folderId));
  return [...used, ...suggestions.filter((s) => s.place && !used.includes(s))];
}

/** Catalog entries that match a search by name or alias, best first, leaving out tracked ones. */
export function searchCatalog(catalog: CatalogProduct[], query: string, tracked: Set<string>, limit = 6): CatalogProduct[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const score = (c: CatalogProduct) => {
    const names = [c.name, ...c.names].map((n) => n.toLowerCase());
    if (names.some((n) => n === q)) return 0;
    if (names.some((n) => n.startsWith(q))) return 1;
    if (names.some((n) => n.includes(q))) return 2;
    return -1;
  };
  return catalog
    .filter((c) => !tracked.has(c.id))
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.c.name.localeCompare(b.c.name))
    .slice(0, limit)
    .map((x) => x.c);
}

/** How tracked software stands, most urgent first: its vulnerabilities, its support, a newer release, or why it is not checked. */
export function describeStatus(p: TrackedSoftware): { text: string; tone: "bad" | "warn" | "ok" | "quiet" } {
  if (p.vulnerabilities > 0) return { text: `${plural(p.vulnerabilities, "known vulnerability", "known vulnerabilities")} in ${p.version}`, tone: "bad" };
  if (p.support) return { text: p.support, tone: "warn" };
  if (p.latest) return { text: `${p.latest} is available`, tone: "warn" };
  if (p.error) return { text: p.error, tone: "warn" };
  if (!p.version) return { text: "Set a version to check it for vulnerabilities", tone: "quiet" };
  if (p.checked > 0) return { text: `No known vulnerability in ${p.version}`, tone: "ok" };
  return { text: `Watching ${describeCoverage(p.covers)}`, tone: "quiet" };
}

/** Tracked software that needs a look, for the overview: vulnerable, out of support or behind, most urgent first. */
export function needingAttention(products: TrackedSoftware[]): TrackedSoftware[] {
  const rank = (p: TrackedSoftware) => (p.vulnerabilities > 0 ? 0 : p.support ? 1 : p.latest ? 2 : 3);
  return products.filter((p) => rank(p) < 3).sort((a, b) => rank(a) - rank(b) || b.vulnerabilities - a.vulnerabilities || a.name.localeCompare(b.name));
}
