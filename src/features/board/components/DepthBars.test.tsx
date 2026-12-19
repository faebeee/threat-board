import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DepthBars } from "./DepthBars";

describe("DepthBars", () => {
  it("shows how many packages sit at each depth and how many are vulnerable", () => {
    render(<DepthBars counts={{ direct: 46, indirect: 512, deep: 483, dev: 1243 }} vulnerable={{ direct: 1, indirect: 0, deep: 1, dev: 0 }} />);
    expect(screen.getByText("Development only").parentElement).toHaveTextContent("1,243 packages · 0 vulnerable");
    expect(screen.getByRole<HTMLMeterElement>("meter", { name: "Direct packages" }).value).toBe(46);
  });

  it("waits for the installed packages", () => {
    render(<DepthBars counts={null} vulnerable={{ direct: 0, indirect: 0, deep: 0, dev: 0 }} />);
    expect(screen.getByText(/Counting/)).toBeInTheDocument();
  });
});
