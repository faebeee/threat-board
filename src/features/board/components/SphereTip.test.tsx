import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makePackage } from "@/test/fixtures";
import { SphereTip } from "./SphereTip";

describe("SphereTip", () => {
  it("names the package, project, path and fix next to the dot", () => {
    render(<SphereTip row={makePackage({ name: "next", severity: "critical", fix: "14.2.25", direct: true })} project="shop" x={100} y={50} />);
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent("CRIT");
    expect(tip).toHaveTextContent("next 4.17.15");
    expect(tip).toHaveTextContent("shop · direct · fix 14.2.25");
    expect(tip.style.getPropertyValue("translate")).toBe("114px 30px");
  });
});
