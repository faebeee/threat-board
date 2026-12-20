import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { api, SnapshotProvider, type LevelHistory, type Snapshot } from "@/shared/api";
import { makeSnapshot, NOW } from "@/test/fixtures";
import { useThreatHistories } from "./useThreatHistories";

let snapshot: Snapshot = makeSnapshot();
const wrapper = ({ children }: { children: ReactNode }) => createElement(SnapshotProvider, { snapshot, children });
const all: LevelHistory[] = [{ folderId: "a", points: [] }];

describe("useThreatHistories", () => {
  it("loads every project's history, and again after a check", async () => {
    snapshot = makeSnapshot({ lastCheck: NOW - 60 });
    const load = vi.spyOn(api, "threatHistory").mockResolvedValue(all);
    const { result, rerender } = renderHook(() => useThreatHistories(), { wrapper });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual(all));
    snapshot = makeSnapshot({ lastCheck: NOW });
    rerender();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it("is empty when loading fails", async () => {
    vi.spyOn(api, "threatHistory").mockRejectedValue("no");
    const { result } = renderHook(() => useThreatHistories(), { wrapper });
    await waitFor(() => expect(result.current).toEqual([]));
  });
});
