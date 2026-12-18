import type { Risk } from "@/shared/api";
import { SeverityChip } from "@/shared/ui";
import { SEVERITY_LABEL, SEVERITY_SHORT } from "@/shared/lib/severity";

/** The severity chip of a risk. Notes are outlined, like unrated findings. */
export function RiskLevel({ severity, long = false }: { severity: Risk["severity"]; long?: boolean }) {
  if (severity === "note") return <SeverityChip level="unknown">{long ? "Note" : "NOTE"}</SeverityChip>;
  return <SeverityChip level={severity}>{long ? SEVERITY_LABEL[severity] : SEVERITY_SHORT[severity]}</SeverityChip>;
}
