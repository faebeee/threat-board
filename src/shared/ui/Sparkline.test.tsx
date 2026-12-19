import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Sparkline } from "./Sparkline";

describe("Sparkline", () => {
  it("draws the values as a named line in its tone", () => {
    render(<Sparkline values={[1, 3, 2]} label="Open findings: 1 to 2" tone="up" />);
    const line = screen.getByRole("img", { name: "Open findings: 1 to 2" });
    expect(line).toHaveAttribute("data-tone", "up");
    expect(line.querySelector("polyline")).toHaveAttribute("points", "0.0,27.0 60.0,3.0 120.0,15.0");
  });

  it("draws nothing with fewer than two values", () => {
    const { container } = render(<Sparkline values={[4]} label="x" />);
    expect(container).toBeEmptyDOMElement();
  });
});
