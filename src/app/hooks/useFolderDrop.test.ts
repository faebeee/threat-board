import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { dragDropHandlers } from "@/test/tauri";
import { useFolderDrop } from "./useFolderDrop";

const send = (payload: { type: string; paths?: string[] }) => act(() => dragDropHandlers.forEach((h) => h({ payload })));

describe("useFolderDrop", () => {
  it("says while something is dragged over the window, and hands over dropped folders", async () => {
    const onDrop = vi.fn();
    const { result } = renderHook(() => useFolderDrop(onDrop));
    await waitFor(() => expect(dragDropHandlers.size).toBe(1));
    send({ type: "enter" });
    expect(result.current).toBe(true);
    send({ type: "drop", paths: ["/work/shop"] });
    expect(result.current).toBe(false);
    expect(onDrop).toHaveBeenCalledWith(["/work/shop"]);
  });

  it("uses the latest handler without subscribing again, and stops on unmount", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender, unmount } = renderHook(({ onDrop }) => useFolderDrop(onDrop), { initialProps: { onDrop: first } });
    await waitFor(() => expect(dragDropHandlers.size).toBe(1));
    rerender({ onDrop: second });
    send({ type: "drop", paths: ["/a"] });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(["/a"]);
    expect(dragDropHandlers.size).toBe(1);
    unmount();
    await waitFor(() => expect(dragDropHandlers.size).toBe(0));
  });
});
