import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { api, SnapshotProvider } from "@/shared/api";
import { ToastProvider } from "@/shared/ui";
import { makeBriefing, makeSnapshot } from "@/test/fixtures";
import { useBriefing } from "./useBriefing";

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(ToastProvider, null, createElement(SnapshotProvider, { snapshot: makeSnapshot(), children }));

describe("useBriefing", () => {
  it("is null without an id and loads nothing", () => {
    const one = vi.spyOn(api, "briefing");
    const { result } = renderHook(() => useBriefing(null), { wrapper });
    expect(result.current).toBeNull();
    expect(one).not.toHaveBeenCalled();
  });

  it("is undefined while a briefing loads, also after switching to another", async () => {
    const one = vi.spyOn(api, "briefing").mockImplementation((id) => Promise.resolve(makeBriefing({ id })));
    const { result, rerender } = renderHook(({ id }) => useBriefing(id), { wrapper, initialProps: { id: "2026-12-18" } });
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current?.id).toBe("2026-12-18"));
    rerender({ id: "2026-12-17" });
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current?.id).toBe("2026-12-17"));
    expect(one).toHaveBeenCalledTimes(2);
  });

  it("is null for an id that is not kept, and when loading fails", async () => {
    vi.spyOn(api, "briefing").mockResolvedValueOnce(null).mockRejectedValueOnce("broken");
    const { result, rerender } = renderHook(({ id }) => useBriefing(id), { wrapper, initialProps: { id: "gone" } });
    await waitFor(() => expect(result.current).toBeNull());
    rerender({ id: "other" });
    await waitFor(() => expect(result.current).toBeNull());
    expect(document.querySelector('[role="alert"]')).toHaveTextContent("broken");
  });
});
