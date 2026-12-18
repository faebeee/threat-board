import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CountUp } from "./CountUp";

describe("CountUp", () => {
  it("shows the value, counts toward a new one, and lands on it after 400 ms", () => {
    // Fake animation frames and clock, so the count runs the same every time.
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const view = (value: number) => (
      <span data-testid="n">
        <CountUp value={value} />
      </span>
    );
    const { rerender } = render(view(1200));
    expect(screen.getByTestId("n")).toHaveTextContent("1,200");
    rerender(view(5));
    act(() => {
      vi.advanceTimersByTime(100);
    });
    const midway = Number(screen.getByTestId("n").textContent?.replace(",", ""));
    expect(midway).toBeLessThan(1200);
    expect(midway).toBeGreaterThan(5);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByTestId("n")).toHaveTextContent(/^5$/);
  });
});
