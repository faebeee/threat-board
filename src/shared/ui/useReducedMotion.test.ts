import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useReducedMotion } from "./useReducedMotion";

function fakeMedia(matches: boolean) {
  const listeners = new Set<() => void>();
  const m = {
    matches,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  };
  vi.stubGlobal("matchMedia", () => m);
  return {
    m,
    set: (value: boolean) => {
      m.matches = value;
      listeners.forEach((l) => l());
    },
  };
}

describe("useReducedMotion", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is false where the system can't say", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(renderHook(() => useReducedMotion()).result.current).toBe(false);
  });

  it("follows the system setting", () => {
    const media = fakeMedia(false);
    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);
    act(() => media.set(true));
    expect(result.current).toBe(true);
  });
});
