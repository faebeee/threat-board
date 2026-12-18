import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { api, SnapshotProvider, type Snapshot } from "@/shared/api";
import { makeSnapshot, NOW } from "@/test/fixtures";
import { useInventory } from "./useInventory";

let snapshot: Snapshot = makeSnapshot();
const wrapper = ({ children }: { children: ReactNode }) => createElement(SnapshotProvider, { snapshot, children });

describe("useInventory", () => {
  it("loads the installed packages, and again after a check", async () => {
    snapshot = makeSnapshot({ lastCheck: NOW - 60 });
    const load = vi.spyOn(api, "inventory").mockResolvedValue([{ folderId: "f", packages: [] }]);
    const { result, rerender } = renderHook(() => useInventory(), { wrapper });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual([{ folderId: "f", packages: [] }]));
    snapshot = makeSnapshot({ lastCheck: NOW });
    rerender();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it("stays empty when loading fails", async () => {
    snapshot = makeSnapshot();
    const load = vi.spyOn(api, "inventory").mockRejectedValue("no");
    const { result } = renderHook(() => useInventory(), { wrapper });
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });
});
