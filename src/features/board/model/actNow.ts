import type { PackageRow, Severity } from "@/shared/api";

const SEVERITY: Severity[] = ["critical", "high", "moderate", "low", "unknown"];

/** How urgent a finding is, lower first: act now, then malicious or exploited, then severity, then direct use. */
export const urgency = (row: PackageRow): number =>
  (row.tier === "act" ? 0 : 100) + (row.malware || row.exploited ? 0 : 10) + SEVERITY.indexOf(row.severity) * 2 + (row.direct ? 0 : 1);

/** The few open findings the overview lists under "Act now", most urgent first. */
export function actNow(rows: PackageRow[], count = 3): PackageRow[] {
  return rows
    .filter((r) => r.tier !== "dismissed")
    .sort((a, b) => urgency(a) - urgency(b))
    .slice(0, count);
}
