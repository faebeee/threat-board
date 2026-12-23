import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeSnapshot, makeSoftware } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { SoftwarePanel } from "./SoftwarePanel";

const board = (products = [makeSoftware()]) => makeSnapshot({ software: { products, suggestions: [], catalog: [] } });

describe("SoftwarePanel", () => {
  it("is hidden while nothing is tracked", () => {
    const { container } = renderWithBoard(<SoftwarePanel />, { snapshot: board([]) });
    expect(container).toBeEmptyDOMElement();
  });

  it("says when nothing needs an update", () => {
    renderWithBoard(<SoftwarePanel />, { snapshot: board() });
    expect(screen.getByText("1 product tracked")).toBeInTheDocument();
    expect(screen.getByText("Nothing to update in the software you track.")).toBeInTheDocument();
  });

  it("lists what needs a look and opens the software of its project", async () => {
    const manage = vi.fn();
    const products = [
      makeSoftware({ id: "k", name: "Kubernetes", version: "1.28.3", support: "Support for 1.28 ended on 28 June 2025" }),
      makeSoftware({ vulnerabilities: 2 }),
    ];
    const { user } = renderWithBoard(<SoftwarePanel onManage={manage} />, { snapshot: board(products) });
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("1Password 8.10.302 known vulnerabilities in 8.10.30shop");
    expect(items[1]).toHaveTextContent("Support for 1.28 ended on 28 June 2025");
    await user.click(screen.getByRole("button", { name: "1Password: open the software of shop" }));
    expect(manage).toHaveBeenCalledWith("/work/shop");
  });
});
