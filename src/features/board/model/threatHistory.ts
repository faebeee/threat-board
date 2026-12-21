/**
 * A project's threat level over time (DESIGN_SPEC.md §16.13 "Threat level over time"): the recorded points cut to a
 * range, as spans of one level, the changes of level, and how long each level lasted.
 */
import type { LevelHistory, LevelPoint } from "@/shared/api";
import { plural } from "@/shared/lib/format";

export type Level = LevelPoint["level"];

/** The levels from the calmest up, as the chart stacks its lanes from the bottom. */
export const LEVELS: readonly Level[] = ["clear", "guarded", "elevated", "severe"];

/** Each level's name as the screen writes it. */
export const LEVEL_LABEL: Record<Level, string> = { clear: "Clear", guarded: "Guarded", elevated: "Elevated", severe: "Severe" };

/** The ranges the chart offers. */
export const RANGES = ["month", "quarter", "year"] as const;
export type Range = (typeof RANGES)[number];

/** Each range's length in days. */
export const RANGE_DAYS: Record<Range, number> = { month: 30, quarter: 90, year: 365 };

const DAY = 86_400;

/** One stretch of time at one level, with the point that began it. */
export interface Span {
  from: number;
  to: number;
  point: LevelPoint;
}

/**
 * The stretches between `from` and `to`, each lasting until the next point, the last until `to`. A point before the
 * range carries its level into it; the time before the first point is left out, as nothing was recorded then.
 */
export function spans(points: LevelPoint[], from: number, to: number): Span[] {
  const out: Span[] = [];
  points.forEach((point, i) => {
    const end = Math.min(points[i + 1]?.at ?? to, to);
    const start = Math.max(point.at, from);
    if (end <= start) return;
    const last = out[out.length - 1];
    // Counts change more often than the level; the chart shows the level.
    if (last && last.point.level === point.level && last.to === start) last.to = end;
    else out.push({ from: start, to: end, point });
  });
  return out;
}

/** One change of level, and the level before it. */
export interface Change {
  at: number;
  point: LevelPoint;
  /** Null for the first recorded point. */
  before: Level | null;
}

/** The points where the level changed, newest first. */
export function changes(points: LevelPoint[]): Change[] {
  const out: Change[] = [];
  points.forEach((point, i) => {
    const before = i > 0 ? points[i - 1].level : null;
    if (before !== point.level) out.push({ at: point.at, point, before });
  });
  return out.reverse();
}

/** The severities a point counts, from the most severe down, as the findings chart stacks them from the bottom. */
export const COUNTED = ["critical", "high", "moderate", "low"] as const;
export type Counted = (typeof COUNTED)[number];

const SHORT: Record<Counted, string> = { critical: "crit", high: "high", moderate: "med", low: "low" };

/** The open vulnerable packages of a point, whatever their severity. */
export const total = (p: LevelPoint): number => p.critical + p.high + p.moderate + p.low;

/** A point's counts in one line: "3 open: 1 crit · 2 high, 1 to act on now", or "none open". */
export function countLine(p: LevelPoint): string {
  const n = total(p);
  if (n === 0) return "none open";
  const parts = COUNTED.filter((s) => p[s] > 0).map((s) => `${p[s]} ${SHORT[s]}`);
  return `${n} open: ${parts.join(" · ")}${p.act > 0 ? `, ${p.act} to act on now` : ""}`;
}

/** Every stretch between two points in the range, without joining those of one level: the counts change within one. */
export function steps(points: LevelPoint[], from: number, to: number): Span[] {
  return points.map((point, i) => ({ from: Math.max(point.at, from), to: Math.min(points[i + 1]?.at ?? to, to), point })).filter((s) => s.to > s.from);
}

/** The open findings now, at the start of the range, and at their highest in it; null with nothing in the range. */
export function findingStats(list: Span[]): { now: number; start: number; peak: number; peakAt: number } | null {
  if (list.length === 0) return null;
  const top = list.reduce((a, b) => (total(b.point) > total(a.point) ? b : a));
  return { now: total(list[list.length - 1].point), start: total(list[0].point), peak: total(top.point), peakAt: top.from };
}

/** How many seconds of the range were spent at each level. */
export function timeAt(list: Span[]): Record<Level, number> {
  const out: Record<Level, number> = { clear: 0, guarded: 0, elevated: 0, severe: 0 };
  for (const s of list) out[s.point.level] += s.to - s.from;
  return out;
}

/** A length of time in whole days, or hours below a day: "12 days", "5 hours", "under an hour". */
export function duration(seconds: number): string {
  if (seconds >= DAY) return plural(Math.round(seconds / DAY), "day");
  const h = Math.round(seconds / 3600);
  return h >= 1 ? plural(h, "hour") : "under an hour";
}

/** The given range up to now, in seconds. */
export const lastDays = (range: Range, now = Date.now() / 1000): { from: number; to: number } => ({ from: now - RANGE_DAYS[range] * DAY, to: now });

const same = (a: LevelPoint, b: LevelPoint) => a.level === b.level && COUNTED.every((k) => a[k] === b[k]) && a.act === b.act;

/**
 * Every project's points as one history: at each recorded change, the worst level of any project, named with the
 * project it comes from, and the counts added up. A project counts from its first point on.
 */
export function combine(histories: LevelHistory[], names: ReadonlyMap<string, string>): LevelPoint[] {
  const times = [...new Set(histories.flatMap((h) => h.points.map((p) => p.at)))].sort((a, b) => a - b);
  const out: LevelPoint[] = [];
  for (const at of times) {
    const current = histories.flatMap((h) => {
      const before = h.points.filter((x) => x.at <= at);
      return before.length > 0 ? [{ p: before[before.length - 1], name: names.get(h.folderId) ?? h.folderId }] : [];
    });
    const worst = current.reduce((a, b) => (LEVELS.indexOf(b.p.level) > LEVELS.indexOf(a.p.level) ? b : a));
    const sum = (k: "act" | Counted) => current.reduce((n, c) => n + c.p[k], 0);
    const point: LevelPoint = {
      at,
      level: worst.p.level,
      why: worst.p.level === "clear" ? "No open findings" : `${worst.name}: ${worst.p.why}`,
      act: sum("act"),
      critical: sum("critical"),
      high: sum("high"),
      moderate: sum("moderate"),
      low: sum("low"),
    };
    if (out.length === 0 || !same(out[out.length - 1], point)) out.push(point);
  }
  return out;
}

/** The width and height of the box `stepLine` draws in; a chart scales it to its own size. */
export const LINE_BOX = { w: 1000, h: 100 } as const;

/**
 * A step line through the stretches of the range, as an SVG path in a `LINE_BOX`: time runs from `from` on the left to
 * `to` on the right, and `value` from 0 at the bottom to `scale` at the top. Empty with no stretches.
 */
export function stepLine(list: Span[], from: number, to: number, value: (p: LevelPoint) => number, scale: number): string {
  const x = (t: number) => Math.round(((t - from) / (to - from)) * LINE_BOX.w * 10) / 10;
  const y = (n: number) => Math.round((LINE_BOX.h - (n / Math.max(1, scale)) * LINE_BOX.h) * 10) / 10;
  return list.map((s, i) => `${i === 0 ? `M${x(s.from)} ${y(value(s.point))}` : `V${y(value(s.point))}`} H${x(s.to)}`).join(" ");
}
