import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makePackage } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { TopAction } from "./TopAction";

describe("TopAction", () => {
  it("copies the fix command", async () => {
    const { user } = renderWithBoard(<TopAction row={makePackage({ tier: "act" })} checked={10} waiting={0} onOpen={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Copy fix" }));
    await expect(navigator.clipboard.readText()).resolves.toBe("npm install lodash@4.17.21");
  });

  it("opens a finding that has no command", async () => {
    const onOpen = vi.fn();
    const row = makePackage({ fix: null });
    const { user } = renderWithBoard(<TopAction row={row} checked={10} waiting={0} onOpen={onOpen} />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(row.key);
  });

  it("shows the coverage without findings", () => {
    renderWithBoard(<TopAction row={undefined} checked={1200} waiting={3} onOpen={() => {}} />);
    expect(screen.getByText("1,200 packages checked, 3 still waiting")).toBeInTheDocument();
  });
});
