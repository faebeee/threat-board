import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useTicker } from "./useTicker";

afterEach(() => vi.useRealTimers());

it("useTicker renders again on each tick, and stops on unmount", () => {
  vi.useFakeTimers();
  let renders = 0;
  const { unmount } = renderHook(() => {
    renders++;
    useTicker(1000);
  });
  const start = renders;
  for (let tick = 0; tick < 3; tick++) {
    act(() => {
      vi.advanceTimersByTime(1000);
    });
  }
  expect(renders - start).toBe(3);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
