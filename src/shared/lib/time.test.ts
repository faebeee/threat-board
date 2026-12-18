import { describe, expect, it } from "vitest";
import { minuteOf, timeOfDay } from "./time";

describe("time of day", () => {
  it("turns minutes into a time and back", () => {
    expect(timeOfDay(360)).toBe("06:00");
    expect(timeOfDay(23 * 60 + 45)).toBe("23:45");
    expect(timeOfDay(-5)).toBe("00:00");
    expect(timeOfDay(5000)).toBe("23:59");
    expect(minuteOf("06:30")).toBe(390);
    expect(minuteOf(" 7:05 ")).toBe(425);
  });

  it("refuses what is not a time of day", () => {
    expect(minuteOf("")).toBeNull();
    expect(minuteOf("24:00")).toBeNull();
    expect(minuteOf("06:60")).toBeNull();
    expect(minuteOf("six")).toBeNull();
  });
});
