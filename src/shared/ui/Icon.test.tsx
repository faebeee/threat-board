import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Icon } from "./Icon";

describe("Icon", () => {
  it("is a decorative line icon", () => {
    const { container } = render(<Icon name="check" />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("width", "16");
    expect(svg).toHaveAttribute("stroke", "currentColor");
    expect(svg.querySelector("path")).not.toBeNull();
  });

  it("takes a size, color and stroke width", () => {
    const { container } = render(<Icon name="folder" size={40} color="var(--accent)" width={1.6} />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("height", "40");
    expect(svg).toHaveAttribute("stroke", "var(--accent)");
    expect(svg).toHaveAttribute("stroke-width", "1.6");
  });
});
