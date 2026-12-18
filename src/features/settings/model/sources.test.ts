import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSource, NOW } from "@/test/fixtures";
import { describeSource } from "./sources";

describe("describeSource", () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("describes a source", () => {
    expect(describeSource(makeSource())).toBe("Read 10 minutes ago");
    expect(describeSource(makeSource({ enabled: false, error: "x" }))).toBe("Paused");
    expect(describeSource(makeSource({ error: "HTTP 404" }))).toBe("HTTP 404");
    expect(describeSource(makeSource({ lastFetch: 0 }))).toBe("Not read yet");
  });
});
