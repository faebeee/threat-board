import { describe, expect, it } from "vitest";
import type { LevelPoint } from "@/shared/api";
import { changes, combine, countLine, duration, findingStats, lastDays, spans, steps, timeAt, total, stepLine } from "./threatHistory";

const DAY = 86_400;
const point = (at: number, level: LevelPoint["level"], o: Partial<LevelPoint> = {}): LevelPoint => ({
  at,
  level,
  why: `${level} because`,
  act: 0,
  critical: 0,
  high: 0,
  moderate: 0,
  low: 0,
  ...o,
});
const history = [point(0, "guarded"), point(5 * DAY, "elevated", { act: 1 }), point(6 * DAY, "elevated", { act: 2 }), point(8 * DAY, "clear")];

describe("spans", () => {
  it("lasts each level until the next change, the last until the end, joining points of the same level", () => {
    expect(spans(history, 0, 10 * DAY).map((s) => [s.point.level, s.from / DAY, s.to / DAY])).toEqual([
      ["guarded", 0, 5],
      ["elevated", 5, 8],
      ["clear", 8, 10],
    ]);
  });

  it("carries a level from before the range into it, and leaves out the time before the first point", () => {
    expect(spans(history, 7 * DAY, 9 * DAY).map((s) => [s.point.level, s.from / DAY, s.to / DAY])).toEqual([
      ["elevated", 7, 8],
      ["clear", 8, 9],
    ]);
    expect(spans([point(3 * DAY, "severe")], 0, 4 * DAY)).toEqual([{ from: 3 * DAY, to: 4 * DAY, point: point(3 * DAY, "severe") }]);
    expect(spans([], 0, DAY)).toEqual([]);
  });
});

describe("changes", () => {
  it("lists the changes of level newest first, from the first recorded one", () => {
    expect(changes(history).map((c) => [c.before, c.point.level, c.at / DAY])).toEqual([
      ["elevated", "clear", 8],
      ["guarded", "elevated", 5],
      [null, "guarded", 0],
    ]);
  });
});

describe("timeAt", () => {
  it("adds up the time spent at each level", () => {
    expect(timeAt(spans(history, 0, 10 * DAY))).toEqual({ guarded: 5 * DAY, elevated: 3 * DAY, clear: 2 * DAY, severe: 0 });
  });
});

describe("duration", () => {
  it("says days, hours, or under an hour", () => {
    expect([duration(DAY), duration(2.6 * DAY), duration(5 * 3600), duration(1200)]).toEqual(["1 day", "3 days", "5 hours", "under an hour"]);
  });
});

describe("lastDays", () => {
  it("ends now and goes back the range's length", () => {
    expect(lastDays("quarter", 100 * DAY)).toEqual({ from: 10 * DAY, to: 100 * DAY });
  });
});

describe("counts", () => {
  const counted = [
    point(0, "guarded", { low: 2 }),
    point(5 * DAY, "elevated", { act: 1, critical: 1, low: 2 }),
    point(6 * DAY, "elevated", { act: 2, critical: 2, high: 3, low: 2 }),
  ];

  it("totals a point and writes its counts in one line", () => {
    expect(total(counted[2])).toBe(7);
    expect(countLine(counted[2])).toBe("7 open: 2 crit · 3 high · 2 low, 2 to act on now");
    expect(countLine(counted[0])).toBe("2 open: 2 low");
    expect(countLine(point(0, "clear"))).toBe("none open");
  });

  it("keeps a step per point, even within one level, cut to the range", () => {
    expect(steps(counted, DAY, 8 * DAY).map((s) => [total(s.point), s.from / DAY, s.to / DAY])).toEqual([
      [2, 1, 5],
      [3, 5, 6],
      [7, 6, 8],
    ]);
  });

  it("says how many are open now, at the start of the range and at most", () => {
    expect(findingStats(steps(counted, DAY, 8 * DAY))).toEqual({ now: 7, start: 2, peak: 7, peakAt: 6 * DAY });
    expect(findingStats([])).toBeNull();
  });
});

describe("combine", () => {
  const names = new Map([
    ["a", "acme-web"],
    ["b", "docs"],
  ]);

  it("takes the worst level of any project with its name, and adds up the counts", () => {
    const all = combine(
      [
        { folderId: "a", points: [point(0, "guarded", { low: 2 }), point(4 * DAY, "severe", { why: "next: exploited", act: 1, critical: 1, low: 2 })] },
        { folderId: "b", points: [point(2 * DAY, "elevated", { why: "1 package needs action", act: 1, high: 1 })] },
      ],
      names,
    );
    expect(all.map((p) => [p.at / DAY, p.level, p.why, total(p), p.act])).toEqual([
      [0, "guarded", "acme-web: guarded because", 2, 0],
      [2, "elevated", "docs: 1 package needs action", 3, 1],
      [4, "severe", "acme-web: next: exploited", 4, 2],
    ]);
  });

  it("keeps a point only when the total changes, and says so plainly when all is clear", () => {
    const all = combine(
      [
        { folderId: "a", points: [point(0, "clear")] },
        { folderId: "b", points: [point(DAY, "clear")] },
      ],
      names,
    );
    expect(all).toEqual([point(0, "clear", { why: "No open findings" })]);
    expect(combine([], names)).toEqual([]);
  });
});

describe("stepLine", () => {
  const at = (t: number, low: number): LevelPoint => ({ at: t, level: "guarded", why: "", act: 0, critical: 0, high: 0, moderate: 0, low });
  it("draws one level per stretch across the box, scaled to the top", () => {
    const list = steps([at(0, 2), at(50, 4)], 0, 100);
    expect(stepLine(list, 0, 100, total, 4)).toBe("M0 50 H500 V0 H1000");
  });

  it("starts where recording starts, and is empty with nothing in the range", () => {
    expect(stepLine(steps([at(25, 0)], 0, 100), 0, 100, total, 0)).toBe("M250 100 H1000");
    expect(stepLine([], 0, 100, total, 1)).toBe("");
  });
});
