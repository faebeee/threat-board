import type { PackageRow, Risk } from "@/shared/api";
import type { IntelItem } from "@/features/intel";
import { mustRemove } from "@/features/packages";

export type ThreatLevel = "severe" | "elevated" | "guarded" | "clear";

export interface Threat {
  level: ThreatLevel;
  label: string;
  /** One line that names the reason for the level. */
  why: string;
}

/**
 * The overall threat level of the board (DESIGN_SPEC.md, "Threat level"), from the most to the least urgent reason:
 * something exploited or malicious that is used directly, anything to act on, a serious risk or finding, anything open.
 */
export function threatLevel(rows: PackageRow[], intel: IntelItem[], risks: Risk[] = []): Threat {
  const open = rows.filter((r) => r.tier !== "dismissed");
  const kevDirect = open.find((r) => r.tier === "act" && r.direct && !r.dev && (r.exploited || r.malware));
  if (kevDirect)
    return {
      level: "severe",
      label: "SEVERE",
      why: `${kevDirect.name}: ${mustRemove(kevDirect) ? "malicious package" : kevDirect.malware ? "compromised by attackers" : "exploited in attacks"}, used directly`,
    };
  const act = open.filter((r) => r.tier === "act");
  const actNews = intel.find((i) => i.band === "act");
  if (act.length) return { level: "elevated", label: "ELEVATED", why: `${act.length} package${act.length === 1 ? " needs" : "s need"} action` };
  if (actNews) return { level: "elevated", label: "ELEVATED", why: `New report: ${actNews.title}` };
  const risk = risks.find((r) => !r.dismissed && (r.severity === "critical" || r.severity === "high"));
  if (risk) return { level: "elevated", label: "ELEVATED", why: risk.title };
  const serious = open.find((r) => r.severity === "critical" || r.severity === "high");
  if (serious) return { level: "elevated", label: "ELEVATED", why: `${serious.name}: ${serious.severity} vulnerability` };
  if (open.length) return { level: "guarded", label: "GUARDED", why: `${open.length} lower-risk finding${open.length === 1 ? "" : "s"} open` };
  const lesser = risks.filter((r) => !r.dismissed && r.severity === "moderate").length;
  if (lesser) return { level: "guarded", label: "GUARDED", why: `${lesser} other risk${lesser === 1 ? "" : "s"} to look at` };
  return { level: "clear", label: "CLEAR", why: "No open findings" };
}
