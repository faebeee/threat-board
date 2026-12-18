import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TOAST_MS, useToast } from "./toastContext";
import { ToastProvider } from "./ToastProvider";

function Trigger({ text, tone }: { text: string; tone?: "error" }) {
  const toast = useToast();
  return <button onClick={() => toast(text, tone)}>Show</button>;
}

describe("ToastProvider", () => {
  afterEach(() => vi.useRealTimers());

  it("shows a message as a status, then hides it", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger text="Copied" />
      </ToastProvider>,
    );
    act(() => screen.getByRole("button").click());
    expect(screen.getByRole("status")).toHaveTextContent("Copied");
    act(() => {
      vi.advanceTimersByTime(TOAST_MS.info);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows an error as an alert for longer", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger text="Folder not found" tone="error" />
      </ToastProvider>,
    );
    act(() => screen.getByRole("button").click());
    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("data-tone", "error");
    act(() => {
      vi.advanceTimersByTime(TOAST_MS.info);
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(TOAST_MS.error - TOAST_MS.info);
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("replaces the message and restarts its time", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger text="Second" />
      </ToastProvider>,
    );
    act(() => screen.getByRole("button").click());
    act(() => {
      vi.advanceTimersByTime(TOAST_MS.info - 100);
    });
    act(() => screen.getByRole("button").click());
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByRole("status")).toHaveTextContent("Second");
  });
});
