import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makePackage } from "@/test/fixtures";
import { MapTip } from "./MapTip";

describe("MapTip", () => {
  it("names the package, projects, path and fix next to the dot", () => {
    render(<MapTip row={makePackage({ name: "next", severity: "critical", fix: "14.2.25", direct: true })} projects={["shop", "panel"]} left={50} top={25} />);
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent("CRIT");
    expect(tip).toHaveTextContent("next 4.17.15");
    expect(tip).toHaveTextContent("shop, panel · direct · fix 14.2.25");
    expect(tip.style.left).toBe("50%");
    expect(tip.style.top).toBe("25%");
  });

  it("opens on the side it is given", () => {
    render(<MapTip row={makePackage()} projects={["shop"]} left={10} top={10} side="left" />);
    expect(screen.getByRole("tooltip")).toHaveAttribute("data-side", "left");
  });
});
