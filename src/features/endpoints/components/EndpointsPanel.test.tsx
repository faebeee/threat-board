import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeEndpoint, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { EndpointsPanel } from "./EndpointsPanel";

describe("EndpointsPanel", () => {
  it("is hidden while no address is watched", () => {
    const { container } = renderWithBoard(<EndpointsPanel />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists what is down first and opens the endpoints of its project", async () => {
    const manage = vi.fn();
    const endpoints = [makeEndpoint(), makeEndpoint({ id: "d", name: "api", status: "down", since: NOW - 7200, error: "timed out" })];
    const { user } = renderWithBoard(<EndpointsPanel onManage={manage} />, { snapshot: makeSnapshot({ endpoints }) });
    expect(screen.getByText("1 of 2 endpoints up")).toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: "Your endpoints" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("apiDown for 2 hours: timed out");
    expect(within(rows[1]).getByRole("link", { name: "shop.example" })).toHaveAttribute("href", "https://shop.example/");
    await user.click(screen.getByRole("button", { name: "api: open the endpoints of shop" }));
    expect(manage).toHaveBeenCalledWith("/work/shop");
  });
});
