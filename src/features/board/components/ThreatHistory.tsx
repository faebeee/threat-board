import { useState } from "react";
import type { LevelPoint } from "@/shared/api";
import { day, short } from "@/shared/lib/format";
import { EmptyState, ToggleGroup } from "@/shared/ui";
import { plural } from "@/shared/lib/format";
import {
  changes,
  countLine,
  duration,
  findingStats,
  lastDays,
  LEVEL_LABEL,
  LEVELS,
  LINE_BOX,
  RANGES,
  spans,
  stepLine,
  steps,
  total,
  timeAt,
  type Range,
} from "../model/threatHistory";

export interface ThreatHistoryProps {
  /** The project's name, for the chart's description. */
  project: string;
  /** Its recorded points, oldest first; null while they load. */
  points: LevelPoint[] | null;
}

const RANGE_LABEL: Record<Range, string> = { month: "30 days", quarter: "90 days", year: "Year" };
/** How many changes the list shows. */
const SHOWN = 6;

/**
 * A project's threat over time (DESIGN_SPEC.md §16.4): the open findings as one glowing step line, with the ones to act
 * on now dashed under it and the threat level as a thin strip along its foot; the time at each level and the findings
 * now and at their highest in the range; and the latest changes of level with their reasons and counts.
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
  const x = (t: number) => ((t - from) / (to - from)) * LINE_BOX.w;
  const spent = [...LEVELS].reverse().filter((l) => time[l] > 0);
  const summary = spent.map((l) => `${LEVEL_LABEL[l]} for ${duration(time[l])}`).join(", ");
  const recent = changes(points).slice(0, SHOWN);
  const since = points[0].at;
  const counted = steps(points, from, to);
  const stats = findingStats(counted);
  const scale = Math.max(1, stats?.peak ?? 0);
  const line = counted.length > 0 ? stepLine(counted, from, to, total, scale) : "";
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

      <div className="lv-plot">
        <svg className="lv-chart" viewBox={`0 0 ${LINE_BOX.w} ${LINE_BOX.h}`} preserveAspectRatio="none" role="img" aria-label={findingsLabel}>
          <line className="lv-base" x1={0} x2={LINE_BOX.w} y1={LINE_BOX.h} y2={LINE_BOX.h} />
          {line && (
            <>
              <path className="lv-area" d={`${line} V${LINE_BOX.h} H${x(counted[0].from)} Z`} />
              <path className="lv-act" d={stepLine(counted, from, to, (p) => p.act, scale)} />
              <path className="lv-total" d={line} />
            </>
          )}
          {counted.map((s) => (
            <rect key={s.from} className="lv-hit" x={x(s.from)} y={0} width={Math.max(1, x(s.to) - x(s.from))} height={LINE_BOX.h}>
              <title>{`${short(s.from)} to ${short(s.to)}: ${countLine(s.point)}`}</title>
            </rect>
          ))}
        </svg>
        <svg
          className="lv-levels"
          viewBox={`0 0 ${LINE_BOX.w} 1`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Threat level of ${project} over the last ${rangeName}: ${summary || "nothing recorded in this range"}.`}
        >
          {list.map((s) => (
            <rect key={s.from} className="lv-span" data-level={s.point.level} x={x(s.from)} y={0} width={Math.max(1, x(s.to) - x(s.from))} height={1}>
              <title>{`${LEVEL_LABEL[s.point.level]} from ${short(s.from)} to ${short(s.to)}: ${s.point.why}`}</title>
            </rect>
          ))}
        </svg>
        <span className="lv-axis meta" aria-hidden="true">
          <span>{day(Math.max(from, since))}</span>
          <span>now</span>
        </span>
      </div>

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
        <span className="legend">
          <span className="lv-total-key" />
          Open findings
        </span>
        <span className="legend">
          <span className="lv-act-key" />
          To act on now
        </span>
        <span className="legend">
          <span className="lv-level-key" />
          Threat level
        </span>
      </div>
      <p className="hint">
        Recorded at every check since {day(since)}: the level, and the open vulnerable packages by severity. News reports are not counted, unlike the gauge.
      </p>
    </div>
  );
}
