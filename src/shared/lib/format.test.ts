import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOW } from "@/test/fixtures";
import { ago, day, errorText, plural, short, toSeconds, truncate } from "./format";

describe("format", () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it.each([
    [NOW - 10, "just now"],
    [NOW - 5 * 60, "5 minutes ago"],
    [NOW - 3 * 3600, "3 hours ago"],
    [NOW - 86400, "yesterday"],
    [NOW + 2 * 86400, "in 2 days"],
    [0, "never"],
  ])("ago(%s) is %s", (when, text) => {
    expect(ago(when)).toBe(text);
  });

  it("shows a date for anything older than about six weeks", () => {
    expect(ago(NOW - 90 * 86400)).toBe("Sep 19, 2026");
  });

  it("writes a day without the time", () => {
    expect(day(NOW)).toBe("Dec 18, 2026");
    expect(day(0)).toBe("");
  });

  it("accepts ISO dates", () => {
    expect(ago(new Date((NOW - 120) * 1000).toISOString())).toBe("2 minutes ago");
    expect(toSeconds("not a date")).toBe(0);
  });

  it.each([
    [NOW - 30, "now"],
    [NOW - 3 * 60, "3m"],
    [NOW - 2 * 3600, "2h"],
    [NOW - 4 * 86400, "4d"],
    [0, ""],
  ])("short(%s) is %s", (when, text) => {
    expect(short(when)).toBe(text);
  });

  it("counts with the right noun", () => {
    expect(plural(1, "package")).toBe("1 package");
    expect(plural(2304, "package")).toBe("2,304 packages");
    expect(plural(2, "dependency", "dependencies")).toBe("2 dependencies");
  });

  it("truncates long text only", () => {
    expect(truncate("short", 10)).toBe("short");
    expect(truncate("a long sentence", 6)).toBe("a long…");
  });

  it("reads errors of any kind", () => {
    expect(errorText(new Error("boom"))).toBe("boom");
    expect(errorText("Folder not found")).toBe("Folder not found");
  });
});
