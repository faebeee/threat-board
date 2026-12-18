import { act, renderHook, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useAction, useCopy, useToast } from "./toastContext";
import { ToastProvider } from "./ToastProvider";

const wrapper = ({ children }: { children: ReactNode }) => createElement(ToastProvider, null, children);
const toastText = () => document.querySelector(".toast")?.textContent;

describe("toast hooks", () => {
  it("useToast does nothing without a provider", () => {
    const { result } = renderHook(() => useToast());
    expect(() => result.current("Hello")).not.toThrow();
  });

  it("useCopy copies and says so, or says that it failed", async () => {
    userEvent.setup(); // installs a clipboard in jsdom
    const { result } = renderHook(() => useCopy(), { wrapper });
    await act(() => result.current("npm test"));
    await expect(navigator.clipboard.readText()).resolves.toBe("npm test");
    expect(toastText()).toBe("Copied");
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    await act(() => result.current("x"));
    expect(toastText()).toBe("Could not copy");
  });

  it("useAction shows why a backend call failed", async () => {
    const { result } = renderHook(() => useAction(), { wrapper });
    act(() => result.current(Promise.reject(new Error("Folder not found"))));
    await waitFor(() => expect(toastText()).toBe("Folder not found"));
  });

  it("useAction stays quiet when the call works", async () => {
    const { result } = renderHook(() => useAction(), { wrapper });
    act(() => result.current(Promise.resolve()));
    await act(() => Promise.resolve());
    expect(toastText()).toBeUndefined();
  });
});
