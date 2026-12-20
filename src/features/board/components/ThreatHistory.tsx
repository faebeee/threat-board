import { useState } from "react";
import type { LevelPoint } from "@/shared/api";
import { day, short } from "@/shared/lib/format";
import { EmptyState, ToggleGroup } from "@/shared/ui";
import { plural } from "@/shared/lib/format";
import { SEVERITY_LABEL } from "@/shared/lib/severity";
import {
  changes,
  countLine,
  COUNTED,
  duration,
  findingStats,
  lastDays,
  LEVEL_LABEL,
  LEVELS,
  RANGES,
  spans,
  steps,
  timeAt,
  type Range,
} from "../model/threatHistory";

export interface ThreatHistoryProps {
  /** The project's name, for the chart's description. */
  project: string;
  /** Its recorded points, oldest first; null while they load. */
  points: LevelPoint[] | null;
}

const W = 720;
const LEFT = 78;
const RIGHT = W - 8;
const TOP = 6;
const LANE = 28;
/** The findings band under the level lanes. */
/** The level lanes' height; the findings are a chart of their own under them, on the same time axis. */
const LEVELS_H = TOP + LANE * LEVELS.length + 4;
const FTOP = 6;
const FH = 72;
const AXIS = FTOP + FH + 16;
const RANGE_LABEL: Record<Range, string> = { month: "30 days", quarter: "90 days", year: "Year" };
/** How many changes the list shows. */
const SHOWN = 6;

/**
 * A project's threat level over time (DESIGN_SPEC.md §16.13): one lane per level with the time spent in each, and
 * under it the open findings stacked by severity, on one time axis; the time at each level and the findings now and
 * at their highest in the range; and the latest changes of level with their reasons and counts.
 */
export function ThreatHistory({ project, points }: ThreatHistoryProps) {
  const [range, setRange] = useState<Range>("month");
  if (points === null) return <p className="hint">Loading the history…</p>;
  if (points.length === 0)
    return (
      <EmptyState>
        <EmptyState.Text>No level recorded yet. It is recorded at every check from now on.</EmptyState.Text>
      </EmptyState>
    );

  const { from, to } = lastDays(range);
  const list = spans(points, from, to);
  const time = timeAt(list);
  const x = (t: number) => LEFT + ((t - from) / (to - from)) * (RIGHT - LEFT);
  const laneY = (level: LevelPoint["level"]) => TOP + (LEVELS.length - 1 - LEVELS.indexOf(level)) * LANE;
  const spent = [...LEVELS].reverse().filter((l) => time[l] > 0);
  const summary = spent.map((l) => `${LEVEL_LABEL[l]} for ${duration(time[l])}`).join(", ");
  const recent = changes(points).slice(0, SHOWN);
  const since = points[0].at;
  const counted = steps(points, from, to);
  const stats = findingStats(counted);
  const scale = Math.max(1, stats?.peak ?? 0);
  const y = (n: number) => FTOP + FH - (n / scale) * FH;
  const rangeName = range === "year" ? "year" : RANGE_LABEL[range];
  const findingsLabel = stats
    ? `Open findings of ${project} over the last ${rangeName}: ${stats.start} at the start, ${stats.now} now, at most ${stats.peak}.`
    : `Open findings of ${project}: nothing recorded in the last ${rangeName}.`;

  return (
    <div className="lv">
      <div className="lv-head">
        <ul className="lv-time" aria-label="Time at each level">
          {spent.map((l) => (
            <li key={l} data-level={l}>
              <span className="lv-swatch" aria-hidden="true" />
              {LEVEL_LABEL[l]} <span className="meta">{duration(time[l])}</span>
            </li>
          ))}
        </ul>
        {stats && (
          <ul className="lv-time" aria-label="Open findings">
            <li>
              Now <strong>{stats.now}</strong>
            </li>
            <li>
              At most <strong>{stats.peak}</strong> <span className="meta">{short(stats.peakAt)}</span>
            </li>
            <li>
              {stats.now === stats.start ? (
                <span className="meta">no change in {rangeName === "year" ? "a year" : rangeName}</span>
              ) : (
                <span className="meta">
                  {stats.now > stats.start ? "+" : "−"}
                  {plural(Math.abs(stats.now - stats.start), "finding")} in {rangeName === "year" ? "a year" : rangeName}
                </span>
              )}
            </li>
          </ul>
        )}
        <span className="spacer" />
        <ToggleGroup label="Range" value={range} onChange={setRange}>
          {RANGES.map((r) => (
            <ToggleGroup.Item key={r} value={r}>
              {RANGE_LABEL[r]}
            </ToggleGroup.Item>
          ))}
        </ToggleGroup>
      </div>

      <svg
        className="lv-chart"
        viewBox={`0 0 ${W} ${LEVELS_H}`}
        role="img"
        aria-label={`Threat level of ${project} over the last ${rangeName}: ${summary || "nothing recorded in this range"}.`}
      >
        {LEVELS.map((l) => (
          <g key={l} className="lv-lane" data-level={l}>
            <line x1={LEFT} x2={RIGHT} y1={laneY(l) + LANE / 2} y2={laneY(l) + LANE / 2} />
            <text x={0} y={laneY(l) + LANE / 2 + 4}>
              {LEVEL_LABEL[l]}
            </text>
          </g>
        ))}
        {since > from && <rect className="lv-before" x={LEFT} y={TOP} width={Math.max(0, x(since) - LEFT)} height={LANE * LEVELS.length} />}
        {list.map((s, i) => {
          const next = list[i + 1];
          return (
            <g key={s.from}>
              <rect
                className="lv-span"
                data-level={s.point.level}
                x={x(s.from)}
                y={laneY(s.point.level) + 5}
                width={Math.max(2, x(s.to) - x(s.from))}
                height={LANE - 10}
                rx={4}
              >
                <title>{`${LEVEL_LABEL[s.point.level]} from ${short(s.from)} to ${short(s.to)}: ${s.point.why}`}</title>
              </rect>
              {next && <line className="lv-step" x1={x(s.to)} x2={x(s.to)} y1={laneY(s.point.level) + LANE / 2} y2={laneY(next.point.level) + LANE / 2} />}
            </g>
          );
        })}
      </svg>
      <svg className="lv-chart" viewBox={`0 0 ${W} ${AXIS + 6}`} role="img" aria-label={findingsLabel}>
        <g>
          <g className="lv-lane" aria-hidden="true">
            <line x1={LEFT} x2={RIGHT} y1={FTOP + FH} y2={FTOP + FH} />
            <text x={0} y={FTOP + 10}>
              Findings
            </text>
            <text x={LEFT - 8} y={FTOP + 4} textAnchor="end" className="lv-scale">
              {scale}
            </text>
          </g>
          {since > from && <rect className="lv-before" x={LEFT} y={FTOP} width={Math.max(0, x(since) - LEFT)} height={FH} />}
          {counted.map((s) => {
            let below = 0;
            return (
              <g key={s.from} className="lv-count">
                <title>{`${short(s.from)} to ${short(s.to)}: ${countLine(s.point)}`}</title>
                {COUNTED.map((sev) => {
                  const n = s.point[sev];
                  if (n === 0) return null;
                  const top = y(below + n);
                  const bottom = y(below);
                  below += n;
                  return (
                    <rect
                      key={sev}
                      className="lv-bar"
                      data-severity={sev}
                      x={x(s.from)}
                      y={top}
                      width={Math.max(1, x(s.to) - x(s.from))}
                      height={bottom - top}
                    />
                  );
                })}
                {s.point.act > 0 && <line className="lv-act" x1={x(s.from)} x2={x(s.to)} y1={y(s.point.act)} y2={y(s.point.act)} />}
              </g>
            );
          })}
        </g>
        <g className="lv-axis" aria-hidden="true">
          <text x={LEFT} y={AXIS}>
            {day(from)}
          </text>
          <text x={RIGHT} y={AXIS} textAnchor="end">
            now
          </text>
        </g>
      </svg>

      <h3 className="section-label">Changes of level</h3>
      <ol className="lv-changes">
        {recent.map((c) => (
          <li key={c.at} data-level={c.point.level}>
            <span className="lv-swatch" aria-hidden="true" />
            <span>
              <strong>{c.before ? `${LEVEL_LABEL[c.before]} → ${LEVEL_LABEL[c.point.level]}` : `${LEVEL_LABEL[c.point.level]}, first recorded`}</strong>
              <span className="meta">
                {" "}
                · {c.point.why} · {countLine(c.point)}
              </span>
            </span>
            <time className="meta" dateTime={new Date(c.at * 1000).toISOString()}>
              {short(c.at)}
            </time>
          </li>
        ))}
      </ol>
      <div className="lv-legend" aria-hidden="true">
        {COUNTED.map((sev) => (
          <span key={sev} className="legend">
            <span className="lv-swatch" data-severity={sev} />
            {sev === "low" ? `${SEVERITY_LABEL.low} and unknown` : SEVERITY_LABEL[sev]}
          </span>
        ))}
        <span className="legend">
          <span className="lv-act-key" />
          To act on now
        </span>
      </div>
      <p className="hint">
        Recorded at every check since {day(since)}: the level, and the open vulnerable packages by severity. News reports are not counted, unlike the gauge.
      </p>
    </div>
  );
}
