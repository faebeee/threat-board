import { describe, expect, it, vi } from "vitest";
import { dragDropHandlers, openDialog, openUrl, windowMock } from "@/test/tauri";
import { dragWindow, onFolderDrop, openExternal, pickFolders } from "./system";

describe("system", () => {
  it("opens links in the browser", async () => {
    await openExternal("https://osv.dev");
    expect(openUrl).toHaveBeenCalledWith("https://osv.dev");
  });

  it("picks folders, and nothing when cancelled", async () => {
    openDialog.mockResolvedValueOnce(["/a", "/b"]);
    await expect(pickFolders()).resolves.toEqual(["/a", "/b"]);
    await expect(pickFolders()).resolves.toEqual([]);
  });

  it("reports dragging over the window and dropped folders", async () => {
    const onState = vi.fn();
    const onDrop = vi.fn();
    await onFolderDrop(onState, onDrop);
    const send = (payload: { type: string; paths?: string[] }) => dragDropHandlers.forEach((h) => h({ payload }));
    send({ type: "enter" });
    send({ type: "over" });
    send({ type: "drop", paths: ["/work/shop"] });
    send({ type: "leave" });
    expect(onState.mock.calls.map(([s]) => s as string)).toEqual(["hover", "hover", "none", "none"]);
    expect(onDrop).toHaveBeenCalledWith(["/work/shop"]);
  });

  it("drags the window, or maximizes it on a double click", async () => {
    await dragWindow(false);
    await dragWindow(true);
    expect(windowMock.startDragging).toHaveBeenCalledTimes(1);
    expect(windowMock.toggleMaximize).toHaveBeenCalledTimes(1);
  });
});
