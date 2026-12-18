import { describe, expect, it } from "vitest";
import { makeIntelItem, NOW } from "@/test/fixtures";
import { hourly } from "./volume";

describe("hourly", () => {
  it("puts the last day of reports in hourly buckets by urgency", () => {
    const items = [
      makeIntelItem({ id: "a", published: NOW - 60, band: "act" }),
      makeIntelItem({ id: "b", published: NOW - 120, band: "today", relevant: true }),
      makeIntelItem({ id: "c", published: NOW - 3 * 3600, band: "fyi", relevant: false }),
      makeIntelItem({ id: "d", published: NOW - 30 * 3600, band: "act" }),
    ];
    const hours = hourly(items, NOW);
    expect(hours).toHaveLength(24);
    expect(hours[23]).toMatchObject({ act: 1, relevant: 1, other: 0 });
    expect(hours[21].other).toBe(1);
    expect(hourly([makeIntelItem({ published: NOW + 60 })], NOW).every((h) => h.other === 0)).toBe(true);
    expect(hours.reduce((n, h) => n + h.act + h.relevant + h.other, 0)).toBe(3);
    expect(hours[0].start).toBeLessThan(hours[23].start);
  });
});
