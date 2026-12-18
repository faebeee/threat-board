import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { openDialog } from "@/test/tauri";
import { useAddFolders } from "./useAddFolders";

describe("useAddFolders", () => {
  it("adds one picked folder and switches to it", async () => {
    openDialog.mockResolvedValue(["/work/shop"]);
    const add = vi.spyOn(api, "addFolder").mockResolvedValue("id-shop");
    const onAdded = vi.fn();
    const { result } = renderHook(() => useAddFolders(onAdded));
    await act(() => result.current.choose());
    expect(add).toHaveBeenCalledWith("/work/shop");
    expect(onAdded).toHaveBeenCalledWith("id-shop");
  });

  it("adds several folders without switching, and does nothing when cancelled", async () => {
    const add = vi.spyOn(api, "addFolder").mockResolvedValue("id");
    const onAdded = vi.fn();
    const { result } = renderHook(() => useAddFolders(onAdded));
    await act(() => result.current.add(["/a", "/b"]));
    expect(add).toHaveBeenCalledTimes(2);
    await act(() => result.current.choose());
    expect(add).toHaveBeenCalledTimes(2);
    expect(onAdded).not.toHaveBeenCalled();
  });

  it("keeps the last failure until it is cleared", async () => {
    vi.spyOn(api, "addFolder").mockRejectedValue("Not a folder");
    const { result } = renderHook(() => useAddFolders(() => {}));
    await act(() => result.current.add(["/tmp/file.txt"]));
    expect(result.current.error).toBe("Not a folder");
    act(() => result.current.clearError());
    expect(result.current.error).toBe("");
  });
});
