import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useStoredToggle } from "./useStoredToggle";

describe("useStoredToggle", () => {
  it("starts as given, and remembers the choice", () => {
    const first = renderHook(() => useStoredToggle("summary", true));
    expect(first.result.current[0]).toBe(true);
    act(() => first.result.current[1]());
    expect(first.result.current[0]).toBe(false);
    expect(localStorage.getItem("summary")).toBe("closed");
    first.unmount();
    const second = renderHook(() => useStoredToggle("summary", true));
    expect(second.result.current[0]).toBe(false);
    act(() => second.result.current[1]());
    expect(localStorage.getItem("summary")).toBe("open");
  });

  it("keeps each key apart", () => {
    localStorage.setItem("a", "closed");
    expect(renderHook(() => useStoredToggle("b", false)).result.current[0]).toBe(false);
    expect(renderHook(() => useStoredToggle("a", true)).result.current[0]).toBe(false);
  });
});
