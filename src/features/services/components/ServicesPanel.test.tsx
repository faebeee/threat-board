import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeService, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ServicesPanel } from "./ServicesPanel";

const board = (...watched: ReturnType<typeof makeService>[]) => makeSnapshot({ services: { watched, suggestions: [] } });
const event = (name: string, phase = "investigating") => ({ name, phase, url: `https://stspg.io/${name}`, started: NOW - 1200 });

describe("ServicesPanel", () => {
  it("is hidden while no service is watched", () => {
    const { container } = renderWithBoard(<ServicesPanel />, { snapshot: board() });
    expect(container).toBeEmptyDOMElement();
  });

  it("lists working services by name only", () => {
    renderWithBoard(<ServicesPanel />, { snapshot: board(makeService(), makeService({ id: "jira", name: "Jira" })) });
    expect(screen.getByText("2 of 2 services operational")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Operational services" })).getAllByRole("link")).toHaveLength(2);
    expect(screen.queryByRole("list", { name: "Services with a problem" })).toBeNull();
  });

  it("shows the incidents and affected parts of a service with a problem", async () => {
    const manage = vi.fn();
    const troubled = makeService({
      folderIds: ["/work/shop"],
      status: "major",
      summary: "Partial System Outage",
      affected: ["Actions", "Webhooks"],
      incidents: [event("Delayed runs"), event("Slow pages"), event("Errors")],
      maintenance: [event("Upgrade", "in progress")],
    });
    const { user } = renderWithBoard(<ServicesPanel onManage={manage} />, { snapshot: board(troubled, makeService({ id: "jira", name: "Jira" })) });
    const list = screen.getByRole("list", { name: "Services with a problem" });
    expect(list).toHaveTextContent("GitHubPartial System Outage");
    expect(list).toHaveTextContent("Used by shop");
    expect(list).toHaveTextContent("Affected: Actions, Webhooks");
    expect(list).toHaveTextContent("Delayed runs investigating · 20m");
    expect(within(list).getByRole("link", { name: "Delayed runs" })).toHaveAttribute("href", "https://stspg.io/Delayed runs");
    expect(list).toHaveTextContent("1 more on the status page");
    await user.click(screen.getByRole("button", { name: "Manage" }));
    expect(manage).toHaveBeenCalled();
  });

  it("shows no stale incidents of a page it can't read", () => {
    renderWithBoard(<ServicesPanel />, { snapshot: board(makeService({ status: "major", error: "timed out", incidents: [event("Delayed runs")] })) });
    expect(screen.getByText(/^Status unknown: timed out/)).toBeInTheDocument();
    expect(screen.queryByText("Delayed runs")).toBeNull();
  });
});
