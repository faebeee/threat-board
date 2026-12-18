import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeIntelItem, NOW } from "@/test/fixtures";
import { IntelVolume } from "./IntelVolume";

describe("IntelVolume", () => {
  afterEach(() => vi.useRealTimers());

  it("counts the reports of the last day and stacks them by urgency", () => {
    vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] });
    const items = [
      makeIntelItem({ id: "a", published: NOW - 60, band: "act" }),
      makeIntelItem({ id: "b", published: NOW - 600, band: "today", relevant: true }),
      makeIntelItem({ id: "c", published: NOW - 7200 }),
    ];
    const { container } = render(<IntelVolume items={items} />);
    expect(screen.getByRole("region", { name: "Intel, last 24 hours" })).toHaveTextContent("3 reports");
    expect(screen.getByRole("img")).toHaveAccessibleName("2 of 3 reports in the last 24 hours concern your code");
    expect(screen.getByText(/concern your code/)).toHaveTextContent("2 concern your code · 1 act now");
    expect(container.querySelectorAll(".bar")).toHaveLength(3);
    expect(container.querySelector('.bar[data-kind="act"]')).not.toBeNull();
  });
});
