import type { Place, Risk, RiskKind } from "@/shared/api";

export const RISK_KINDS: { id: RiskKind; label: string }[] = [
  { id: "secret", label: "Secrets" },
  { id: "action", label: "Workflows" },
  { id: "release", label: "New releases" },
  { id: "eol", label: "End of life" },
  { id: "script", label: "Install scripts" },
];

export const riskKindLabel = (kind: RiskKind): string => RISK_KINDS.find((k) => k.id === kind)?.label ?? kind;

/** Why each kind of risk may be set aside. */
export const RISK_DISMISS_REASONS: Record<RiskKind, string[]> = {
  secret: ["Not a real secret", "Already revoked", "Meant to be public", "Accepted risk"],
  action: ["We trust the publisher", "Accepted risk"],
  release: ["Reviewed", "Accepted risk"],
  eol: ["Support bought separately", "Upgrade is planned", "Accepted risk"],
  script: ["Reviewed", "Accepted risk"],
};

export const isOpenRisk = (r: Risk): boolean => !r.dismissed;

/** Open risks that need a look. Install scripts are an inventory to review, not problems. */
export const openRisks = (risks: Risk[]): Risk[] => risks.filter((r) => isOpenRisk(r) && r.severity !== "note");

/** The key the backend expects when dismissing a risk (`set_dismissed`). */
export const riskDismissKey = (r: Risk): string => `${r.folderId}|risk`;

/** "src/a.ts:3 +2": the first place, and how many more there are. */
export function describePlaces(places: Place[]): string {
  const [first] = places;
  if (!first) return "";
  return `${first.path}${first.line ? `:${first.line}` : ""}${places.length > 1 ? ` +${places.length - 1}` : ""}`;
}

export type RiskFilter = RiskKind | "all" | "dismissed";

/** Risks for a filter tab and a search. "all" means open risks that need a look. */
export function filterRisks(risks: Risk[], kind: RiskFilter, query: string): Risk[] {
  const q = query.trim().toLowerCase();
  return risks.filter(
    (r) =>
      (kind === "dismissed" ? !!r.dismissed : isOpenRisk(r) && (kind === "all" ? r.severity !== "note" : r.kind === kind)) &&
      (!q || `${r.title} ${r.places.map((p) => p.path).join(" ")}`.toLowerCase().includes(q)),
  );
}
