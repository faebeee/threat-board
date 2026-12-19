import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useStoredChoice } from "./useStoredChoice";

const LAYOUTS = ["globe", "flat"] as const;

describe("useStoredChoice", () => {
  it("starts with the first choice and remembers the one made", () => {
    const first = renderHook(() => useStoredChoice("map-layout", LAYOUTS));
    expect(first.result.current[0]).toBe("globe");
    act(() => first.result.current[1]("flat"));
    expect(first.result.current[0]).toBe("flat");
    first.unmount();
    expect(renderHook(() => useStoredChoice("map-layout", LAYOUTS)).result.current[0]).toBe("flat");
  });

  it("ignores a value it does not know", () => {
    localStorage.setItem("map-layout", "cube");
    expect(renderHook(() => useStoredChoice("map-layout", LAYOUTS)).result.current[0]).toBe("globe");
  });
});
