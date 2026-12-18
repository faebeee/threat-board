import { screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { IntelItem } from "../model/intel";
import { makeIntelItem, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { IntelPanel } from "./IntelPanel";

const item = (o: Partial<IntelItem>): IntelItem => makeIntelItem({ id: "news:1", title: "Report", source: "Feed", ...o });

const urgent = item({
  id: "adv:1",
  kind: "advisory",
  title: "Lodash command injection",
  band: "act",
  relevant: true,
  severity: "critical",
  exploited: true,
  note: "Update now.",
});

const quiet = item({ id: "news:2", title: "Unrelated breach", related: [{ id: "news:3", source: "Other", title: "Also", url: "", published: NOW - 7200 }] });

function Panel({ items, onOpen = () => {} }: { items: IntelItem[]; onOpen?: (id: string) => void }) {
  const [query, setQuery] = useState("");
  return <IntelPanel items={items} query={query} onQuery={setQuery} onOpen={onOpen} />;
}

describe("IntelPanel", () => {
  it("shows relevant reports by urgency, and all on request", async () => {
    const { user } = renderWithBoard(<Panel items={[urgent, quiet]} />);
    expect(screen.getByRole("group", { name: "Act now" })).toHaveTextContent("Act now · 1");
    expect(screen.getByText("Update now.")).toBeInTheDocument();
    expect(screen.getByText("KEV")).toBeInTheDocument();
    expect(screen.queryByText("Unrelated breach")).toBeNull();
    await user.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByRole("group", { name: "FYI" })).toHaveTextContent("Unrelated breach");
    expect(screen.getByText(/Feed \+1 source · 1h/)).toBeInTheDocument();
  });

  it("searches and opens a report", async () => {
    const onOpen = vi.fn();
    const { user } = renderWithBoard(<Panel items={[urgent, quiet]} onOpen={onOpen} />);
    await user.type(screen.getByRole("searchbox", { name: "Search reports" }), "nothing");
    expect(screen.getByText("No relevant reports right now.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all 2" }));
    await user.clear(screen.getByRole("searchbox"));
    await user.click(screen.getByText("Unrelated breach"));
    expect(onOpen).toHaveBeenCalledWith("news:2");
  });

  it("explains an empty stream", () => {
    renderWithBoard(<Panel items={[]} />);
    expect(screen.getByText("No reports yet. They appear after the first check of your sources.")).toBeInTheDocument();
  });
});
