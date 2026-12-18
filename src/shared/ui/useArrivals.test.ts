import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useArrivals } from "./useArrivals";

describe("useArrivals", () => {
  it("marks only ids that arrive after the first render", () => {
    const { result, rerender } = renderHook(({ ids }) => useArrivals(ids), { initialProps: { ids: ["a", "b"] } });
    expect([...result.current]).toEqual([]);
    rerender({ ids: ["c", "a", "b"] });
    expect([...result.current]).toEqual(["c"]);
    rerender({ ids: ["c", "a", "b"] });
    expect([...result.current]).toEqual(["c"]);
    rerender({ ids: ["a"] });
    expect([...result.current]).toEqual([]);
  });
});
