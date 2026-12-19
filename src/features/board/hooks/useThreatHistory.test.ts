import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { api, SnapshotProvider, type LevelPoint, type Snapshot } from "@/shared/api";
import { makeSnapshot, NOW } from "@/test/fixtures";
import { useThreatHistory } from "./useThreatHistory";

let snapshot: Snapshot = makeSnapshot();
const wrapper = ({ children }: { children: ReactNode }) => createElement(SnapshotProvider, { snapshot, children });
const point: LevelPoint = { at: NOW, level: "elevated", why: "1 package needs action", act: 1, critical: 0, high: 1, moderate: 0, low: 0 };

describe("useThreatHistory", () => {
  it("loads the project's points, and again after a check", async () => {
    snapshot = makeSnapshot({ lastCheck: NOW - 60 });
    const load = vi.spyOn(api, "threatHistory").mockResolvedValue([
      { folderId: "a", points: [point] },
      { folderId: "b", points: [] },
    ]);
    const { result, rerender } = renderHook(() => useThreatHistory("a"), { wrapper });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual([point]));
    snapshot = makeSnapshot({ lastCheck: NOW });
    rerender();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it("has no points for a project it does not know or when loading fails, and loads nothing without a project", async () => {
    snapshot = makeSnapshot();
    vi.spyOn(api, "threatHistory").mockResolvedValue([]);
    const unknown = renderHook(() => useThreatHistory("x"), { wrapper });
    await waitFor(() => expect(unknown.result.current).toEqual([]));

    const failing = vi.spyOn(api, "threatHistory").mockRejectedValue("no");
    const broken = renderHook(() => useThreatHistory("a"), { wrapper });
    await waitFor(() => expect(broken.result.current).toEqual([]));

    failing.mockClear();
    const none = renderHook(() => useThreatHistory(null), { wrapper });
    expect(none.result.current).toBeNull();
    expect(failing).not.toHaveBeenCalled();
  });
});
