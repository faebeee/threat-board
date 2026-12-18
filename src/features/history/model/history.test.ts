import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExposureHit } from "@/shared/api";
import { NOW } from "@/test/fixtures";
import { dateToSeconds, describeSpan, EMPTY_FORM, summarize, toQuery } from "./history";

const hit = (o: Partial<ExposureHit> = {}): ExposureHit => ({
  folderId: "/work/shop",
  ecosystem: "npm",
  name: "evil",
  version: "1.0.0",
  lockfile: "package-lock.json",
  from: NOW - 86400,
  until: NOW,
  script: false,
  ...o,
});

describe("history", () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("turns the form into a query with whole days", () => {
    const query = toQuery({ ...EMPTY_FORM, name: " evil ", versions: " 1.0.0 ", from: "2026-12-01", to: "2026-12-01" });
    expect(query).toMatchObject({ name: "evil", versions: "1.0.0", ecosystem: "" });
    expect(query.to! - query.from!).toBe(86399);
    expect(toQuery(EMPTY_FORM)).toMatchObject({ from: null, to: null });
    expect(dateToSeconds("not a date")).toBeNull();
  });

  it("says when a version was in the lockfile", () => {
    expect(describeSpan(hit())).toBe("Dec 17, 2026 to Dec 18, 2026");
    expect(describeSpan(hit({ until: 0 }))).toBe("Since Dec 17, 2026, still there");
    expect(describeSpan(hit({ from: 0, until: 0 }))).toBe("Now, in a change not committed yet");
  });

  it("sums up the answer", () => {
    expect(summarize([], 3)).toBe("Not found in the lockfiles of 3 projects, as far back as their history goes.");
    expect(summarize([hit(), hit({ folderId: "b", until: 0 })], 3)).toBe("Found in 2 projects, and still installed in 1.");
    expect(summarize([hit()], 1)).toBe("Found in 1 project.");
  });
});
