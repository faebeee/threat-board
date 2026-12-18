import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeBriefingMeta } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { BriefingList, type BriefingListProps } from "./BriefingList";

const today = makeBriefingMeta();
const yesterday = makeBriefingMeta({
  id: "2026-12-17",
  to: today.to - 86_400,
  headline: "A quiet day: nothing new about your projects.",
  counts: { new: 0, resolved: 0, open: 0, news: 0 },
});

function setup(o: Partial<BriefingListProps> = {}) {
  const props = { list: [today, yesterday], query: "", onQuery: vi.fn(), selected: today.id, onSelect: vi.fn(), ...o };
  return { ...renderWithBoard(<BriefingList {...props} />), ...props };
}

describe("BriefingList", () => {
  it("lists briefings by month and marks the one shown", async () => {
    const { user, onSelect } = setup();
    expect(screen.getByRole("region", { name: "December 2026" })).toBeInTheDocument();
    const first = screen.getByRole("button", { name: /1 new finding, 1 news report\./ });
    expect(first).toHaveAttribute("aria-current", "true");
    expect(first).toHaveTextContent("1 new, 1 news report");
    await user.click(screen.getByRole("button", { name: /A quiet day/ }));
    expect(onSelect).toHaveBeenCalledWith("2026-12-17");
  });

  it("searches as you type", async () => {
    const { user, onQuery } = setup();
    await user.type(screen.getByRole("searchbox", { name: "Search briefings" }), "x");
    expect(onQuery).toHaveBeenCalledWith("x");
  });

  it("says when nothing is kept yet, or nothing matches", () => {
    const { rerender } = setup({ list: [] });
    expect(screen.getByText("None kept yet.")).toBeInTheDocument();
    rerender(<BriefingList list={[]} query="lodash" onQuery={vi.fn()} selected={null} onSelect={vi.fn()} />);
    expect(screen.getByText("No briefing mentions that.")).toBeInTheDocument();
  });
});
