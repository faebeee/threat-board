import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { api, SnapshotProvider, type Snapshot } from "@/shared/api";
import { makeSnapshot, NOW } from "@/test/fixtures";
import { useTrends } from "./useTrends";

let snapshot: Snapshot = makeSnapshot();
const wrapper = ({ children }: { children: ReactNode }) => createElement(SnapshotProvider, { snapshot, children });

describe("useTrends", () => {
  it("loads the trends, and again after a check", async () => {
    snapshot = makeSnapshot({ lastCheck: NOW - 60 });
    const load = vi.spyOn(api, "trends").mockResolvedValue([{ folderId: "f", counts: [1, 2] }]);
    const { result, rerender } = renderHook(() => useTrends(), { wrapper });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual([{ folderId: "f", counts: [1, 2] }]));
    snapshot = makeSnapshot({ lastCheck: NOW });
    rerender();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it("stays empty when loading fails", async () => {
    snapshot = makeSnapshot();
    const load = vi.spyOn(api, "trends").mockRejectedValue("no");
    const { result } = renderHook(() => useTrends(), { wrapper });
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });
});
