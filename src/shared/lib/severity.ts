import type { Severity } from "@/shared/api";

/** Labels from DESIGN_SPEC.md: "moderate" is shown as Medium. */
export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  moderate: "Medium",
  low: "Low",
  unknown: "Not rated",
};

/** Four-letter labels for chips in tables and cards. */
export const SEVERITY_SHORT: Record<Severity, string> = { critical: "CRIT", high: "HIGH", moderate: "MED", low: "LOW", unknown: "N/R" };

/** The severities that get a counter on the board, most severe first. */
export const RATED_SEVERITIES: Severity[] = ["critical", "high", "moderate", "low"];

export const isSerious = (severity: string): boolean => severity === "critical" || severity === "high";
