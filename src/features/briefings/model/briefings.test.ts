import { describe, expect, it } from "vitest";
import type { BriefingMeta } from "@/shared/api";
import { briefingDay, byMonth, countsLine, periodLabel } from "./briefings";

const local = (y: number, m: number, d: number, h = 6, min = 0) => new Date(y, m, d, h, min).getTime() / 1000;
const meta = (to: number): BriefingMeta => ({
  id: String(to),
  from: to - 86_400,
  to,
  written: to,
  headline: "",
  model: "",
  counts: { new: 0, resolved: 0, open: 0, news: 0 },
});

describe("labels", () => {
  it("names the 24 hours a briefing covers", () => {
    expect(periodLabel(local(2026, 11, 17), local(2026, 11, 18))).toBe("Thu, Dec 17, 6:00 AM to Fri, Dec 18, 6:00 AM");
    expect(briefingDay({ to: local(2026, 11, 18) })).toBe("Fri, Dec 18");
  });

  it("counts what happened, leaving out zeros", () => {
    expect(countsLine({ new: 2, resolved: 1, open: 1, news: 3 })).toBe("2 new, 1 resolved, 1 needs action, 3 news reports");
    expect(countsLine({ new: 0, resolved: 0, open: 2, news: 1 })).toBe("2 need action, 1 news report");
    expect(countsLine({ new: 0, resolved: 0, open: 0, news: 0 })).toBe("Quiet");
  });
});

describe("byMonth", () => {
  it("groups briefings by the month they end in, keeping the order", () => {
    const months = byMonth([meta(local(2026, 11, 2)), meta(local(2026, 11, 1)), meta(local(2026, 10, 30))]);
    expect(months.map((m) => [m.label, m.briefings.length])).toEqual([
      ["December 2026", 2],
      ["November 2026", 1],
    ]);
    expect(byMonth([])).toEqual([]);
  });
});
