import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeImage, makePackage, makeRisk, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ExposurePanel, type ExposurePanelProps } from "./ExposurePanel";

function setup(props: Partial<ExposurePanelProps> = {}) {
  const handlers = { onOpenPackage: vi.fn(), onOpenRisk: vi.fn(), onOpenImage: vi.fn(), onClearSeverity: vi.fn() };
  const packages = [makePackage({ tier: "act" }), makePackage({ name: "old", tier: "dismissed" })];
  const view = renderWithBoard(
    <ExposurePanel
      packages={packages}
      risks={[makeRisk()]}
      images={[makeImage()]}
      severity={null}
      showFolder={false}
      checked={1200}
      newKeys={new Set()}
      selectedKey={null}
      {...handlers}
      {...props}
    />,
    { snapshot: makeSnapshot({ packages }) },
  );
  return { ...view, ...handlers };
}

describe("ExposurePanel", () => {
  it("is a panel with a tab for each kind of finding", () => {
    setup();
    expect(screen.getByRole("region", { name: "Exposure" })).toBeInTheDocument();
    const tabs = screen.getByRole("tablist", { name: "Kind of finding" });
    expect([...tabs.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(["Vulnerabilities 1", "Other risks 1", "Containers 1"]);
    expect(screen.getByRole("tab", { name: "Vulnerabilities 1" })).toHaveAttribute("title", "1 package with open advisories, out of 1,200");
  });

  it("shows the selected kind in the tab panel, with a search that fits it", async () => {
    const { user } = setup();
    expect(screen.getByRole("tabpanel", { name: "Vulnerabilities 1" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Find a package or CVE" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Containers 1" }));
    expect(screen.getByRole("tabpanel", { name: "Containers 1" })).toHaveTextContent("node:16-alpine");
    expect(screen.getByRole("searchbox", { name: "Find" })).toBeInTheDocument();
  });

  it("keeps one search across the tabs", async () => {
    const { user } = setup();
    await user.type(screen.getByRole("searchbox"), "zzz");
    await user.click(screen.getByRole("tab", { name: "Other risks 1" }));
    expect(screen.getByText("Nothing matches your search.")).toBeInTheDocument();
  });

  it("opens what is clicked in each tab", async () => {
    const { user, onOpenPackage, onOpenRisk, onOpenImage } = setup();
    await user.click(screen.getByText("lodash"));
    await user.click(screen.getByRole("tab", { name: "Other risks 1" }));
    await user.click(screen.getByText("Stripe live key in .env"));
    await user.click(screen.getByRole("tab", { name: "Containers 1" }));
    await user.click(screen.getByText("node:16-alpine"));
    expect(onOpenPackage).toHaveBeenCalledWith("/work/shop|npm|lodash");
    expect(onOpenRisk).toHaveBeenCalledWith(makeRisk().key);
    expect(onOpenImage).toHaveBeenCalledWith(makeImage().key);
  });
});
