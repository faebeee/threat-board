import { cx } from "@/shared/lib/classNames";
import type { Threat, ThreatLevel } from "../model/threat";

const LEVELS: ThreatLevel[] = ["clear", "guarded", "elevated", "severe"];
const TICKS = 41;
const R = 104;
const CX = 130;
const CY = 128;

/** Where on the half circle a tick sits, from 0 (left) to 1 (right). */
const at = (i: number) => i / (TICKS - 1);

export interface ThreatGaugeProps {
  threat: Threat;
  /** A small gauge for the board's summary strip. */
  compact?: boolean;
}

/**
 * The threat level as a gauge (DESIGN_SPEC.md §16.4): 41 ticks in four bands, lit up to the current level,
 * with a needle that settles into its band when the level changes.
 */
export function ThreatGauge({ threat, compact = false }: ThreatGaugeProps) {
  const level = LEVELS.indexOf(threat.level);
  const needle = -90 + (level * 0.25 + 0.125) * 180;
  return (
    <div className={cx("gauge", compact && "compact")} data-level={threat.level} role="status">
      <svg viewBox="0 0 260 140" aria-hidden="true">
        {Array.from({ length: TICKS }, (_, i) => {
          const band = Math.min(3, Math.floor(at(i) * 4));
          const a = Math.PI * (1 - at(i));
          const major = i % 5 === 0;
          const [r1, r2] = major ? [R - 24, R + 2] : [R - 18, R];
          return (
            <line
              key={i}
              className="tick"
              data-band={LEVELS[band]}
              data-on={band <= level || undefined}
              x1={CX + r1 * Math.cos(a)}
              y1={CY - r1 * Math.sin(a)}
              x2={CX + r2 * Math.cos(a)}
              y2={CY - r2 * Math.sin(a)}
            />
          );
        })}
        <g className="needle" transform={`rotate(${needle} ${CX} ${CY})`}>
          <circle cx={CX} cy={CY - 70} r={5} />
        </g>
      </svg>
      <span className="gauge-step">{level + 1} of 4</span>
      <span className="gauge-level">{threat.label}</span>
      <span className="gauge-why">{threat.why}</span>
    </div>
  );
}
