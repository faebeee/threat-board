import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeFinding, makeFolder, makePackage } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { summarize } from "../model/projects";
import { ProjectCard } from "./ProjectCard";

const shop = makeFolder({ packageCount: 1284 });
const next = makePackage({
  name: "next",
  tier: "act",
  severity: "critical",
  fix: "14.2.25",
  reason: "Exploited in attacks",
  advisories: [makeFinding({ score: 9.1 })],
});
const qs = makePackage({ name: "qs", severity: "moderate", direct: false, fix: "6.5.3", reason: "Indirect" });

function card(rows = [next, qs], trend: number[] | null = [3, 3, 3, 3, 3, 3, 3, 2]) {
  const [project] = summarize([shop], rows, new Set([qs.key]), trend ? [{ folderId: shop.id, counts: trend }] : null);
  const handlers = { onOpen: vi.fn(), onOpenProject: vi.fn() };
  return { ...renderWithBoard(<ProjectCard project={project} installed={null} {...handlers} />), ...handlers };
}

describe("ProjectCard", () => {
  it("shows the worst finding, the counts, the trend and what to do next", () => {
    card();
    expect(screen.getByRole("heading", { name: `${shop.name}1 new` })).toBeInTheDocument();
    expect(screen.getByText("CRIT")).toHaveTextContent("CRIT9.1");
    expect(screen.getByText("2 open")).toBeInTheDocument();
    expect(screen.getByText("−1 this week")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Open findings over the last 14 days: 3 to 2" })).toBeInTheDocument();
    expect(screen.getByText("Act now")).toBeInTheDocument();
    expect(screen.getByText("Update next to 14.2.25")).toBeInTheDocument();
    expect(screen.getByText(/1,284 packages · 1 lockfile/)).toBeInTheDocument();
  });

  it("copies the fix, and opens the project", async () => {
    const { user, onOpenProject } = card();
    await user.click(screen.getByRole("button", { name: "Copy fix" }));
    await expect(navigator.clipboard.readText()).resolves.toBe("npm install next@14.2.25");
    await user.click(screen.getByRole("button", { name: `Open ${shop.name}` }));
    expect(onOpenProject).toHaveBeenCalledWith(shop.id);
  });

  it("opens a fix that has no command to copy", async () => {
    const { user, onOpen } = card([qs]);
    expect(screen.getByText("Next")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show the fix" }));
    expect(onOpen).toHaveBeenCalledWith(qs.key);
  });

  it("says so when nothing is open, and while the trend loads", () => {
    card([], null);
    expect(screen.getByText("Nothing open")).toBeInTheDocument();
    expect(screen.getByText(/none is vulnerable/)).toBeInTheDocument();
    expect(screen.getByText("Loading…")).toBeInTheDocument();
  });
});
