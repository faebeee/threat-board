import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithBoard } from "@/test/render";
import { ThreatReadout } from "./ThreatReadout";

const threat = { level: "elevated" as const, label: "ELEVATED", why: "1 package needs action" };
const counts = { critical: 0, high: 2, moderate: 1, low: 0, unknown: 1 };

describe("ThreatReadout", () => {
  it("shows the level with its reason, and the open findings by severity", () => {
    renderWithBoard(<ThreatReadout threat={threat} counts={counts} scope="shop" onSelect={vi.fn()} />);
    expect(screen.getByText("Threat level · shop")).toBeInTheDocument();
    expect(screen.getByText("ELEVATED")).toBeInTheDocument();
    expect(screen.getByText("1 package needs action")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Open findings: 4 packages" });
    expect(
      within(list)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["0Critical", "2High", "1Medium", "0Low"]);
  });

  it("opens the findings of a severity", async () => {
    const onSelect = vi.fn();
    const { user } = renderWithBoard(<ThreatReadout threat={threat} counts={counts} scope="shop" onSelect={onSelect} />);
    await user.click(screen.getByRole("button", { name: "2 high, open on the board" }));
    expect(onSelect).toHaveBeenCalledWith("high");
  });
});
