import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeSnapshot } from "@/test/fixtures";
import { emit, invokeMock, listenerCount } from "@/test/tauri";
import { setDemo } from "./demo";
import { DEMO_FOLDER_IDS } from "./demoData";
import { useLiveSnapshot } from "./useLiveSnapshot";

describe("useLiveSnapshot", () => {
  it("loads the board, then reloads it on every change", async () => {
    const first = makeSnapshot();
    const second = makeSnapshot({ errors: ["OSV could not connect"] });
    invokeMock.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const { result } = renderHook(() => useLiveSnapshot());
    expect(result.current.snapshot).toBeNull();
    await waitFor(() => expect(result.current.snapshot).toBe(first));
    act(() => emit("changed"));
    await waitFor(() => expect(result.current.snapshot).toBe(second));
  });

  it("follows the progress of the backend", async () => {
    invokeMock.mockResolvedValue(makeSnapshot());
    const { result } = renderHook(() => useLiveSnapshot());
    await waitFor(() => expect(result.current.snapshot).not.toBeNull());
    act(() => emit("progress", { message: "Checking shop" }));
    expect(result.current.progress).toBe("Checking shop");
  });

  it("keeps the last board when a reload fails, and stops listening on unmount", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const first = makeSnapshot();
    invokeMock.mockResolvedValueOnce(first).mockRejectedValueOnce("gone");
    const { result, unmount } = renderHook(() => useLiveSnapshot());
    await waitFor(() => expect(result.current.snapshot).toBe(first));
    act(() => emit("changed"));
    await waitFor(() => expect(error).toHaveBeenCalledWith("Could not load the board", "gone"));
    expect(result.current.snapshot).toBe(first);
    unmount();
    await waitFor(() => expect(listenerCount("changed")).toBe(0));
  });

  it("switches to the demo board and back when demo mode changes, without the backend's progress", async () => {
    const real = makeSnapshot();
    invokeMock.mockResolvedValue(real);
    const { result } = renderHook(() => useLiveSnapshot());
    await waitFor(() => expect(result.current.snapshot).toBe(real));
    act(() => emit("progress", { message: "Checking shop" }));
    act(() => setDemo(true));
    await waitFor(() => expect(result.current.snapshot?.folders.map((f) => f.id)).toEqual([...DEMO_FOLDER_IDS]));
    expect(result.current.progress).toBe("");
    act(() => emit("progress", { message: "Checking shop" }));
    expect(result.current.progress).toBe("");
    act(() => setDemo(false));
    await waitFor(() => expect(result.current.snapshot).toBe(real));
  });
});
