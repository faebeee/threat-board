import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeFixRun } from "@/test/fixtures";
import { emit, listenerCount } from "@/test/tauri";
import { useFixRun } from "./useFixRun";

const target = "/work/shop|npm|lodash";

describe("useFixRun", () => {
  it("returns the saved run of the target", () => {
    const run = makeFixRun();
    const { result } = renderHook(() => useFixRun([makeFixRun({ id: "other", target: "x" }), run], target));
    expect(result.current).toBe(run);
  });

  it("follows the progress of the saved run, but not of other targets", async () => {
    const saved = makeFixRun({ status: "running", message: "Installing" });
    const { result } = renderHook(() => useFixRun([saved], target));
    await waitFor(() => expect(listenerCount("fix")).toBe(1));
    act(() => emit("fix", { ...saved, message: "Running the tests" }));
    expect(result.current?.message).toBe("Running the tests");
    act(() => emit("fix", { ...saved, target: "x", message: "Elsewhere" }));
    expect(result.current?.message).toBe("Running the tests");
  });

  it("ignores progress of an older run once a new one is saved", async () => {
    const { result, rerender } = renderHook(({ fixes }) => useFixRun(fixes, target), { initialProps: { fixes: [makeFixRun({ id: "old" })] } });
    await waitFor(() => expect(listenerCount("fix")).toBe(1));
    act(() => emit("fix", makeFixRun({ id: "old", message: "Old" })));
    const fresh = makeFixRun({ id: "new", message: "New" });
    rerender({ fixes: [fresh] });
    expect(result.current).toBe(fresh);
  });

  it("is undefined without a run, and stops listening on unmount", async () => {
    const { result, unmount } = renderHook(() => useFixRun([], target));
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(listenerCount("fix")).toBe(1));
    unmount();
    await waitFor(() => expect(listenerCount("fix")).toBe(0));
  });
});
