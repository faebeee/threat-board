import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MapTip } from "./MapTip";

describe("MapTip", () => {
  it("shows a severity, a title and a line about it", () => {
    render(
      <MapTip level="critical" title="next 14.1.0">
        shop, panel · direct
      </MapTip>,
    );
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent("CRIT");
    expect(tip).toHaveTextContent("next 14.1.0");
    expect(tip).toHaveTextContent("shop, panel · direct");
    expect(tip).toHaveAttribute("data-side", "right");
  });

  it("opens on the side it is given, without a chip for packages and projects", () => {
    render(
      <MapTip title="react 18.0.0" side="left">
        Direct dependency
      </MapTip>,
    );
    expect(screen.getByRole("tooltip")).toHaveAttribute("data-side", "left");
    expect(screen.queryByText("CRIT")).toBeNull();
  });
});
