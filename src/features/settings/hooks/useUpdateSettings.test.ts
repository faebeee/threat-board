import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { ToastProvider } from "@/shared/ui";
import { makeSettings } from "@/test/fixtures";
import { useUpdateSettings } from "./useUpdateSettings";

const wrapper = ({ children }: { children: ReactNode }) => createElement(ToastProvider, null, children);

describe("useUpdateSettings", () => {
  it("saves a change on top of the other settings", () => {
    const save = vi.spyOn(api, "setSettings").mockResolvedValue();
    const settings = makeSettings();
    const { result } = renderHook(() => useUpdateSettings(settings), { wrapper });
    act(() => result.current({ notifications: false }));
    expect(save).toHaveBeenCalledWith({ ...settings, notifications: false });
  });

  it("reports a failed save", async () => {
    vi.spyOn(api, "setSettings").mockRejectedValue("The settings could not be saved");
    const { result } = renderHook(() => useUpdateSettings(makeSettings()), { wrapper });
    act(() => result.current({ briefingMinute: 420 }));
    await waitFor(() => expect(document.querySelector('[role="alert"]')).toHaveTextContent("The settings could not be saved"));
  });
});
