import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { LevelPoint } from "@/shared/api";
import { NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ThreatHistory } from "./ThreatHistory";

const DAY = 86_400;
const point = (daysAgo: number, level: LevelPoint["level"], why: string, o: Partial<LevelPoint> = {}): LevelPoint => ({
  at: NOW - daysAgo * DAY,
  level,
  why,
  act: 0,
  critical: 0,
  high: 0,
  moderate: 0,
  low: 0,
  ...o,
});
const points = [
  point(60, "guarded", "2 lower-risk findings open", { low: 2 }),
  point(20, "severe", "next: exploited in attacks, used directly", { act: 1, critical: 1, high: 2, low: 2 }),
  point(10, "severe", "next: exploited in attacks, used directly", { act: 2, critical: 2, high: 3, low: 2 }),
  point(5, "elevated", "1 package needs action", { act: 1, high: 1, low: 2 }),
];
const levelChart = () => screen.getByRole("img", { name: /^Threat level of shop/ });
const changeItems = () => screen.getAllByRole("listitem").filter((li) => li.closest("ol"));

describe("ThreatHistory", () => {
  it("shows the time at each level, the chart and the changes in the last 30 days", () => {
    renderWithBoard(<ThreatHistory project="shop" points={points} />);
    expect(levelChart()).toHaveAccessibleName("Threat level of shop over the last 30 days: Severe for 15 days, Elevated for 5 days, Guarded for 10 days.");
    const time = screen.getByRole("list", { name: "Time at each level" });
    expect(Array.from(time.children, (li) => li.textContent)).toEqual(["Severe 15 days", "Elevated 5 days", "Guarded 10 days"]);
    expect(changeItems().map((li) => li.querySelector("strong")?.textContent)).toEqual(["Severe → Elevated", "Guarded → Severe", "Guarded, first recorded"]);
    expect(changeItems()[1]).toHaveTextContent("next: exploited in attacks, used directly");
  });

  it("tracks the open findings: now, at most, how they moved, a chart, and the counts at each change", () => {
    renderWithBoard(<ThreatHistory project="shop" points={points} />);
    const stats = screen.getByRole("list", { name: "Open findings" });
    expect(stats).toHaveTextContent("Now 3");
    expect(stats).toHaveTextContent("At most 7");
    expect(stats).toHaveTextContent("+1 finding in 30 days");
    expect(screen.getByRole("img", { name: "Open findings of shop over the last 30 days: 2 at the start, 3 now, at most 7." })).toBeInTheDocument();
    expect(changeItems()[0]).toHaveTextContent("3 open: 1 high · 2 low, 1 to act on now");
    expect(changeItems()[1]).toHaveTextContent("5 open: 1 crit · 2 high · 2 low, 1 to act on now");
  });

  it("widens the range", async () => {
    const { user } = renderWithBoard(<ThreatHistory project="shop" points={points} />);
    await user.click(screen.getByRole("button", { name: "90 days" }));
    expect(levelChart()).toHaveAccessibleName(/over the last 90 days: Severe for 15 days, Elevated for 5 days, Guarded for 40 days/);
    await user.click(screen.getByRole("button", { name: "Year" }));
    expect(levelChart()).toHaveAccessibleName(/over the last year:/);
    expect(screen.getByRole("list", { name: "Open findings" })).toHaveTextContent("+1 finding in a year");
  });

  it("says when the number of findings did not move", () => {
    renderWithBoard(<ThreatHistory project="shop" points={[point(3, "clear", "No open findings")]} />);
    expect(screen.getByRole("list", { name: "Open findings" })).toHaveTextContent("Now 0");
    expect(screen.getByRole("list", { name: "Open findings" })).toHaveTextContent("no change in 30 days");
    expect(changeItems()[0]).toHaveTextContent("none open");
  });

  it("says when nothing is recorded yet, and while it loads", () => {
    const { rerender } = renderWithBoard(<ThreatHistory project="shop" points={[]} />);
    expect(screen.getByText(/No level recorded yet/)).toBeInTheDocument();
    rerender(<ThreatHistory project="shop" points={null} />);
    expect(screen.getByText("Loading the history…")).toBeInTheDocument();
  });
});
