import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Severity } from "@/shared/api";
import { SeverityCounters } from "./SeverityCounters";

const counts: Record<Severity, number> = { critical: 1, high: 2, moderate: 3, low: 0, unknown: 9 };

describe("SeverityCounters", () => {
  it("counts each rated severity", () => {
    render(<SeverityCounters counts={counts} selected={null} onSelect={() => {}} />);
    const group = screen.getByRole("group", { name: "Open findings by severity" });
    expect([...group.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Critical1", "High2", "Medium3", "Low0"]);
  });

  it("filters by a severity and clears the filter when pressed again", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { rerender } = render(<SeverityCounters counts={counts} selected={null} onSelect={onSelect} />);
    await user.click(screen.getByRole("button", { name: "High 2" }));
    expect(onSelect).toHaveBeenLastCalledWith("high");
    rerender(<SeverityCounters counts={counts} selected="high" onSelect={onSelect} />);
    expect(screen.getByRole("button", { name: "High 2" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "High 2" }));
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });
});
