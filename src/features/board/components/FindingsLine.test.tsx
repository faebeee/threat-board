import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { LevelPoint } from "@/shared/api";
import { NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { FindingsLine } from "./FindingsLine";

const DAY = 86_400;
const point = (daysAgo: number, o: Partial<LevelPoint> = {}): LevelPoint => ({
  at: NOW - daysAgo * DAY,
  level: "elevated",
  why: "",
  act: 0,
  critical: 0,
  high: 0,
  moderate: 0,
  low: 0,
  ...o,
});

describe("FindingsLine", () => {
  it("draws the open findings of the last 30 days as a line, with the number now and how it moved", () => {
    renderWithBoard(
      <FindingsLine project="shop" points={[point(60, { low: 2 }), point(10, { act: 1, critical: 1, high: 2, low: 2 }), point(5, { high: 1, low: 2 })]} />,
    );
    expect(screen.getByRole("img", { name: "Open findings of shop over the last 30 days: 2 at the start, 3 now, at most 5." })).toBeInTheDocument();
    expect(screen.getByText("+1 finding")).toBeInTheDocument();
  });

  it("says when nothing is recorded yet, and while it loads", () => {
    const { rerender } = renderWithBoard(<FindingsLine project="shop" points={[]} />);
    expect(screen.getByText("Open findings are recorded at every check from now on.")).toBeInTheDocument();
    rerender(<FindingsLine project="shop" points={null} />);
    expect(screen.getByText("Loading the history…")).toBeInTheDocument();
  });
});
