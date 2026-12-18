import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Panel } from "./Panel";

describe("Panel", () => {
  it("is a region named by its title", () => {
    render(
      <Panel className="intel">
        <Panel.Header>
          <Panel.Title>Live intel</Panel.Title>
        </Panel.Header>
        <Panel.Header sub>Filters</Panel.Header>
        <Panel.Body className="padded">Reports</Panel.Body>
      </Panel>,
    );
    const region = screen.getByRole("region", { name: "Live intel" });
    expect(region).toHaveClass("panel", "intel");
    expect(screen.getByRole("heading", { level: 2, name: "Live intel" }).parentElement).toHaveClass("panel-head");
    expect(screen.getByText("Filters")).toHaveClass("panel-head", "sub-head");
    expect(screen.getByText("Reports")).toHaveClass("panel-body", "padded");
  });

  it("can carry the page heading", () => {
    render(
      <Panel>
        <Panel.Title level={1}>Link your first project</Panel.Title>
      </Panel>,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Link your first project");
  });

  it("gives each panel its own title id", () => {
    render(
      <>
        <Panel>
          <Panel.Title>One</Panel.Title>
        </Panel>
        <Panel>
          <Panel.Title>Two</Panel.Title>
        </Panel>
      </>,
    );
    expect(screen.getByRole("region", { name: "One" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Two" })).toBeInTheDocument();
  });

  it("refuses a title outside a panel", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Panel.Title>Lost</Panel.Title>)).toThrow("<Panel.Title> must be inside a <Panel>");
  });
});
