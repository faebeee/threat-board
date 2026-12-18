import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSnapshot, makeSource, NOW } from "@/test/fixtures";
import { liveState, sourceHealth } from "./status";

describe("status", () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("is live, busy or degraded", () => {
    expect(liveState(makeSnapshot(), false)).toBe("ok");
    expect(liveState(makeSnapshot(), true)).toBe("busy");
    expect(liveState(makeSnapshot({ errors: ["x"] }), false)).toBe("degraded");
    expect(liveState(makeSnapshot({ sources: [makeSource({ error: "x" })] }), false)).toBe("degraded");
    expect(liveState(makeSnapshot({ sources: [makeSource({ error: "x", enabled: false })] }), false)).toBe("ok");
  });

  it("describes each kind of source", () => {
    const x = makeSource({ id: "x", kind: "x", name: "@cisagov" });
    const ok = sourceHealth(makeSnapshot({ sources: [makeSource(), x], hasXToken: true }));
    expect(ok).toEqual({ advisories: "ok", feeds: { state: "ok", text: "1 feed · 10m" }, x: { state: "ok", text: "X · 1 search" } });

    const bad = sourceHealth(
      makeSnapshot({ errors: ["GitHub's advisories could not connect"], sources: [makeSource({ error: "x" }), makeSource({ id: "b" }), x] }),
    );
    expect(bad).toEqual({ advisories: "warn", feeds: { state: "warn", text: "1 of 2 failing" }, x: { state: "warn", text: "X · needs token" } });

    const off = sourceHealth(makeSnapshot({ sources: [], lastCheck: 0 }));
    expect(off).toEqual({ advisories: "off", feeds: { state: "off", text: "off" }, x: { state: "off", text: "X off" } });
    expect(sourceHealth(makeSnapshot({ sources: [makeSource({ error: "x" })] })).feeds.state).toBe("error");
  });
});
