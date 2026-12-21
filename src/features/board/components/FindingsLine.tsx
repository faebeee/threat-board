import type { LevelPoint } from "@/shared/api";
import { day, plural } from "@/shared/lib/format";
import { findingStats, lastDays, LINE_BOX, stepLine, steps, total } from "../model/threatHistory";

export interface FindingsLineProps {
  /** The project's name, for the chart's description. */
  project: string;
  /** Its recorded points, oldest first; null while they load. */
  points: LevelPoint[] | null;
}

/**
 * A project's open findings over the last 30 days as one line (DESIGN_SPEC.md §16.13), with the ones to act on now as
 * a dashed line under it. It stretches to the width it gets and says when nothing is recorded yet.
 */
export function FindingsLine({ project, points }: FindingsLineProps) {
  if (points === null) return <p className="hint fl-quiet">Loading the history…</p>;
  const { from, to } = lastDays("month");
  const list = steps(points, from, to);
  const stats = findingStats(list);
  if (!stats) return <p className="hint fl-quiet">Open findings are recorded at every check from now on.</p>;
  const scale = Math.max(1, stats.peak);
  const change = stats.now - stats.start;

  return (
    <div className="fl">
      <span className="section-label">Open findings · 30 days</span>
      <svg
        className="fl-chart"
        viewBox={`0 0 ${LINE_BOX.w} ${LINE_BOX.h}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Open findings of ${project} over the last 30 days: ${stats.start} at the start, ${stats.now} now, at most ${stats.peak}.`}
      >
        <line className="fl-base" x1={0} x2={LINE_BOX.w} y1={LINE_BOX.h} y2={LINE_BOX.h} />
        <path className="fl-act" d={stepLine(list, from, to, (p) => p.act, scale)} />
        <path className="fl-total" d={stepLine(list, from, to, total, scale)} />
      </svg>
      <span className="fl-now">
        <strong>{stats.now}</strong>
        <span className="meta">{change === 0 ? "no change" : `${change > 0 ? "+" : "−"}${plural(Math.abs(change), "finding")}`}</span>
      </span>
      <span className="fl-axis meta" aria-hidden="true">
        <span>{day(Math.max(from, points[0].at))}</span>
        <span>now</span>
      </span>
    </div>
  );
}
