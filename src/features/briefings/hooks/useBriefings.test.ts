import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { api, SnapshotProvider, type Snapshot } from "@/shared/api";
import { ToastProvider } from "@/shared/ui";
import { makeBriefingMeta, makeSnapshot, NOW } from "@/test/fixtures";
import { useBriefings } from "./useBriefings";

let snapshot: Snapshot = makeSnapshot();
const wrapper = ({ children }: { children: ReactNode }) => createElement(ToastProvider, null, createElement(SnapshotProvider, { snapshot, children }));

describe("useBriefings", () => {
  it("searches with the trimmed query, and loads again when a briefing is written", async () => {
    snapshot = makeSnapshot();
    const list = vi.spyOn(api, "briefings").mockResolvedValue([makeBriefingMeta()]);
    const { result, rerender } = renderHook(({ q }) => useBriefings(q), { wrapper, initialProps: { q: " lodash " } });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(list).toHaveBeenLastCalledWith("lodash");

    snapshot = makeSnapshot({ summary: { at: NOW, headline: "", points: [], model: "", briefing: "2026-12-18" } });
    rerender({ q: " lodash " });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it("shows an empty list and says why when loading fails", async () => {
    snapshot = makeSnapshot();
    vi.spyOn(api, "briefings").mockRejectedValue("The briefings could not be read");
    const { result } = renderHook(() => useBriefings(""), { wrapper });
    await waitFor(() => expect(result.current).toEqual([]));
    expect(document.querySelector('[role="alert"]')).toHaveTextContent("The briefings could not be read");
  });
});
