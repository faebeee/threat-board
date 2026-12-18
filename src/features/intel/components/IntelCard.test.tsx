import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeIntelItem } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { IntelCard } from "./IntelCard";

describe("IntelCard", () => {
  it("shows urgency, severity, why it matters, source and age, and opens", async () => {
    const onOpen = vi.fn();
    const item = makeIntelItem({ band: "act", severity: "critical", exploited: true, tag: "in lockfile · lodash 4.17.15", note: "Update now." });
    const { user } = renderWithBoard(<IntelCard item={item} onOpen={onOpen} />);
    const card = screen.getByRole("button");
    expect(card).toHaveAttribute("data-band", "act");
    expect(card).toHaveTextContent("Act now");
    expect(card).toHaveTextContent("CRIT");
    expect(card).toHaveTextContent("KEV");
    expect(card).toHaveTextContent("in lockfile · lodash 4.17.15");
    expect(card).toHaveTextContent("Security News · 1h");
    expect(card).toHaveTextContent("Update now.");
    await user.click(card);
    expect(onOpen).toHaveBeenCalled();
  });

  it("keeps FYI reports quiet", () => {
    renderWithBoard(<IntelCard item={makeIntelItem({ note: "Not in your stack.", severity: "unknown" })} onOpen={() => {}} />);
    const card = screen.getByRole("button");
    expect(card).not.toHaveTextContent("FYI");
    expect(card).not.toHaveTextContent("Not in your stack.");
    expect(card.querySelector(".sev")).toBeNull();
  });

  it("counts other sources of the same event", () => {
    const related = [{ id: "b", source: "Other", title: "", url: "", published: 0 }];
    renderWithBoard(<IntelCard item={makeIntelItem({ related })} onOpen={() => {}} />);
    expect(screen.getByRole("button")).toHaveTextContent("Security News +1 source");
  });
  it("drops in when it just arrived", () => {
    renderWithBoard(<IntelCard item={makeIntelItem()} fresh onOpen={() => {}} />);
    expect(screen.getByRole("button")).toHaveClass("arrive");
  });
});
