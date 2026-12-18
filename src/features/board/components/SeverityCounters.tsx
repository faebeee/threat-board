import type { Severity } from "@/shared/api";
import { RATED_SEVERITIES, SEVERITY_LABEL } from "@/shared/lib/severity";
import { CountUp } from "@/shared/ui";

export interface SeverityCountersProps {
  counts: Record<Severity, number>;
  /** The severity the table is filtered to, if any. */
  selected: Severity | null;
  onSelect: (severity: Severity | null) => void;
}

/** One counter per severity. Pressing one filters the vulnerability table; pressing it again clears the filter. */
export function SeverityCounters({ counts, selected, onSelect }: SeverityCountersProps) {
  return (
    <div className="kpis" role="group" aria-label="Open findings by severity">
      {RATED_SEVERITIES.map((s) => (
        <button
          key={s}
          className="kpi"
          data-level={s}
          aria-pressed={selected === s}
          onClick={() => onSelect(selected === s ? null : s)}
          title={`Show only ${SEVERITY_LABEL[s].toLowerCase()} findings`}
        >
          <div className="k">{SEVERITY_LABEL[s]}</div>
          <div className="v">
            <CountUp value={counts[s]} />
          </div>
        </button>
      ))}
    </div>
  );
}
