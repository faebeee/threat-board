import type { Severity } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { RATED_SEVERITIES, SEVERITY_LABEL } from "@/shared/lib/severity";
import type { Threat } from "../model/threat";

export interface ThreatReadoutProps {
  threat: Threat;
  /** Open findings by severity. */
  counts: Record<Severity, number>;
  /** What the level is about: "all projects" or a project's name. */
  scope: string;
  /** Opens the findings of one severity. */
  onSelect: (severity: Severity) => void;
}

/**
 * The readout drawn over a stage (DESIGN_SPEC.md §16.15): the threat level in large light type with its reason, and
 * the open findings by severity as numbers that each open their findings. It has no background of its own.
 */
export function ThreatReadout({ threat, counts, scope, onSelect }: ThreatReadoutProps) {
  const open = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <>
      <p className="readout-level" data-level={threat.level}>
        <span className="section-label">Threat level · {scope}</span>
        <strong>{threat.label}</strong>
        <span className="readout-why">{threat.why}</span>
      </p>
      <ul className="readout-counts" aria-label={`Open findings: ${plural(open, "package")}`}>
        {RATED_SEVERITIES.map((s) => (
          <li key={s}>
            <button data-level={s} onClick={() => onSelect(s)} aria-label={`${counts[s]} ${SEVERITY_LABEL[s].toLowerCase()}, open on the board`}>
              <span className="n">{counts[s]}</span>
              <span className="k">{SEVERITY_LABEL[s]}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
