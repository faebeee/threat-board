import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ThreatGauge } from "./ThreatGauge";

describe("ThreatGauge", () => {
  it("says the level, its step and its reason", () => {
    render(<ThreatGauge threat={{ level: "elevated", label: "ELEVATED", why: "2 packages need action" }} />);
    const gauge = screen.getByRole("status");
    expect(gauge).toHaveAttribute("data-level", "elevated");
    expect(gauge).toHaveTextContent("3 of 4");
    expect(gauge).toHaveTextContent("ELEVATED");
    expect(gauge).toHaveTextContent("2 packages need action");
  });

  it("lights the ticks up to the level only", () => {
    const { container, rerender } = render(<ThreatGauge threat={{ level: "clear", label: "CLEAR", why: "No open findings" }} />);
    const lit = () => container.querySelectorAll(".tick[data-on]").length;
    const clear = lit();
    rerender(<ThreatGauge threat={{ level: "severe", label: "SEVERE", why: "x" }} compact />);
    expect(lit()).toBe(41);
    expect(clear).toBeLessThan(41);
    expect(container.querySelector(".gauge")).toHaveClass("compact");
  });
});
