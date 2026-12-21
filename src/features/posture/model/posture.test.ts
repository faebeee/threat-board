import { describe, expect, it, vi } from "vitest";
import { makePosture, NOW } from "@/test/fixtures";
import { checkedShare, days, daysAgo, daysSince, gaps, knowsPublishers, longestExploited, openWithTarget, overdue, percent, shareOf, years } from "./posture";

describe("percent and shareOf", () => {
  it("round to whole percentages and show tiny shares as under 1%", () => {
    expect(percent(0.123)).toBe("12%");
    expect(percent(0.001)).toBe("<1%");
    expect(percent(0)).toBe("0%");
    expect(shareOf(3, 10)).toBe("30%");
    expect(shareOf(3, 0)).toBe("0%");
  });
});

describe("days, daysSince and years", () => {
  it("count whole days and readable years", () => {
    expect(daysSince(NOW - 10.5 * 86_400, NOW)).toBe(10);
    expect(daysSince(NOW + 100, NOW)).toBe(0);
    expect([days(1), days(12)]).toEqual(["1 day", "12 days"]);
    expect([years(2.44), years(1), years(0.01)]).toEqual(["2.4 years", "1.0 year", "under a month"]);
  });
});

describe("totals", () => {
  it("add up the tiers and find the longest exploited exposure", () => {
    const p = makePosture({
      exposure: {
        exploited: [
          { key: "k", folderId: "f", name: "a", since: NOW - 40 * 86_400 },
          { key: "j", folderId: "f", name: "b", since: NOW - 3 * 86_400 },
        ],
      },
    });
    vi.useFakeTimers({ now: NOW * 1000 });
    expect([overdue(p), openWithTarget(p), longestExploited(p)]).toEqual([1, 1, 40]);
    expect(longestExploited(makePosture())).toBe(0);
    expect(daysAgo(NOW - 2 * 86_400)).toBe(2);
  });
});

describe("coverage", () => {
  it("works out the checked share and lists what could not be read", () => {
    expect(checkedShare(makePosture({ coverage: { packages: 4, checked: 3 } }).coverage)).toBe(0.75);
    expect(checkedShare(makePosture({ coverage: { packages: 0, checked: 0 } }).coverage)).toBe(1);
    const c = makePosture({ coverage: { failed: [["docs", "missing"]], unreadable: [["yarn.lock", "unsupported"]], uncovered: ["go.mod"] } }).coverage;
    expect(gaps(c)).toEqual(["docs could not be checked: missing", "yarn.lock: unsupported", "go.mod is not read"]);
    expect(knowsPublishers(makePosture({ surface: { npmKnown: 0 } }).surface)).toBe(false);
  });
});
