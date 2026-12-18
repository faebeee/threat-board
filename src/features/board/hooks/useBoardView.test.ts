import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeChanges, makeFolder, makeImage, makePackage, makeRisk, makeSnapshot, NOW } from "@/test/fixtures";
import { useBoardView } from "./useBoardView";

const shop = makeFolder();
const panel = makeFolder({ id: "/work/panel", name: "panel", packageCount: 30, unchecked: 2 });
const django = makePackage({ folderId: panel.id, name: "django", severity: "moderate" });
const snapshot = makeSnapshot({
  folders: [shop, panel],
  packages: [makePackage({ tier: "act", severity: "critical" }), makePackage({ name: "old", tier: "dismissed" }), django],
  risks: [makeRisk(), makeRisk({ key: "p", folderId: panel.id })],
  images: [makeImage()],
  changes: makeChanges({ since: NOW - 60, new: [{ key: django.key, risk: false, folderId: panel.id, title: "django", detail: "", rank: 1 }] }),
});

describe("useBoardView", () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("sums up all projects", () => {
    const { result } = renderHook(() => useBoardView(snapshot, null));
    const view = result.current;
    expect(view.packages).toHaveLength(3);
    expect(view.risks).toHaveLength(2);
    expect(view.counts).toEqual({ critical: 1, high: 0, moderate: 1, low: 0, unknown: 0 });
    expect(view.top?.name).toBe("lodash");
    expect(view.checked).toBe(150);
    expect(view.waiting).toBe(2);
    expect(view.newKeys).toEqual(new Set([django.key]));
    expect(view.threat.level).toBe("elevated");
  });

  it("narrows everything to one project", () => {
    const { result } = renderHook(() => useBoardView(snapshot, panel));
    const view = result.current;
    expect(view.packages).toEqual([django]);
    expect(view.risks.map((r) => r.key)).toEqual(["p"]);
    expect(view.images).toEqual([]);
    expect(view.checked).toBe(30);
    expect(view.changes.new).toHaveLength(1);
  });

  it("keeps the same view while nothing changed", () => {
    const { result, rerender } = renderHook(() => useBoardView(snapshot, null));
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});
