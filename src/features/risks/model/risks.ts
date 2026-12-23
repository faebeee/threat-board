import type { Place, Risk, RiskKind } from "@/shared/api";
import type { TriageReason } from "@/shared/lib/triage";

/** Kinds of risk in tab order. `always` ones are shown even when empty, as every project is checked for them. */
export const RISK_KINDS: { id: RiskKind; label: string; always?: boolean }[] = [
  { id: "secret", label: "Secrets", always: true },
  { id: "code", label: "Code", always: true },
  { id: "action", label: "Actions", always: true },
  { id: "pipeline", label: "Pipeline", always: true },
  { id: "infra", label: "Infrastructure", always: true },
  { id: "release", label: "New releases", always: true },
  { id: "eol", label: "End of life", always: true },
  { id: "script", label: "Install scripts", always: true },
  { id: "endpoint", label: "Endpoints" },
  { id: "repo", label: "Repository" },
  { id: "cooldown", label: "Install cooldown" },
  { id: "lookalike", label: "Lookalike names" },
  { id: "maintainer", label: "Maintainers" },
  { id: "deprecated", label: "Deprecated" },
  { id: "unmaintained", label: "Unmaintained" },
  { id: "exposure", label: "Past exposure" },
  { id: "credential", label: "Credentials" },
  { id: "mcp", label: "MCP servers" },
  { id: "extension", label: "Extensions" },
  { id: "software", label: "Software" },
];

/** The kinds to offer as tabs: the usual ones, and the others only when there is something of that kind. */
export const visibleKinds = (risks: Risk[]) => RISK_KINDS.filter((k) => k.always || risks.some((r) => r.kind === k.id));

export const riskKindLabel = (kind: RiskKind): string => RISK_KINDS.find((k) => k.id === kind)?.label ?? kind;

const reason = (label: string, status: TriageReason["status"], reviewDays: number): TriageReason => ({ label, status, reviewDays });
const ACCEPTED = reason("Accepted risk", "accepted", 90);

/** Why each kind of risk may be set aside, and when to look again by default. */
export const RISK_DISMISS_REASONS: Record<RiskKind, TriageReason[]> = {
  secret: [reason("Not a real secret", "wrong_match", 0), reason("Already revoked", "mitigated", 0), reason("Meant to be public", "accepted", 0), ACCEPTED],
  action: [reason("We trust the publisher", "accepted", 180), ACCEPTED],
  pipeline: [
    reason("Only maintainers can trigger it", "mitigated", 180),
    reason("Wrong match", "wrong_match", 0),
    reason("Fix is planned", "planned", 30),
    ACCEPTED,
  ],
  release: [reason("Reviewed", "other", 0), ACCEPTED],
  eol: [reason("Support bought separately", "mitigated", 365), reason("Upgrade is planned", "planned", 90), ACCEPTED],
  script: [reason("Reviewed", "other", 0), ACCEPTED],
  exposure: [reason("Checked: it never ran", "mitigated", 0), reason("Credentials replaced", "mitigated", 0), reason("Wrong match", "wrong_match", 0)],
  credential: [reason("Needed on this computer", "accepted", 90), reason("Not a real credential", "wrong_match", 0), ACCEPTED],
  mcp: [reason("We trust the publisher", "accepted", 90), reason("Not in use", "other", 0), ACCEPTED],
  extension: [reason("Reviewed", "other", 0), reason("We trust the publisher", "accepted", 0)],
  lookalike: [reason("It is the package we meant", "wrong_match", 0), ACCEPTED],
  code: [reason("Nothing from outside reaches it", "mitigated", 0), reason("Wrong match", "wrong_match", 0), reason("Fix is planned", "planned", 30), ACCEPTED],
  deprecated: [reason("Upgrade is planned", "planned", 90), ACCEPTED],
  unmaintained: [reason("Replacement is planned", "planned", 180), reason("Small and stable", "accepted", 365), ACCEPTED],
  maintainer: [reason("Checked: the release is genuine", "other", 0), reason("Handover was announced", "other", 0), ACCEPTED],
  software: [
    reason("Update is planned", "planned", 30),
    reason("Not exposed where we use it", "mitigated", 90),
    reason("Wrong match", "wrong_match", 0),
    ACCEPTED,
  ],
  infra: [
    reason("Public on purpose", "accepted", 180),
    reason("Only used in development", "mitigated", 180),
    reason("Set elsewhere", "mitigated", 180),
    reason("Wrong match", "wrong_match", 0),
    reason("Fix is planned", "planned", 30),
    ACCEPTED,
  ],
  endpoint: [reason("Public on purpose", "accepted", 180), reason("Wrong match", "wrong_match", 0), reason("Fix is planned", "planned", 30), ACCEPTED],
  repo: [reason("I work alone on it", "accepted", 365), reason("Needed as it is", "accepted", 180), ACCEPTED],
  cooldown: [reason("Set in my home folder", "mitigated", 365), ACCEPTED],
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
