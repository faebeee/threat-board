import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeFolder, makePackage, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ActNowPanel } from "./ActNowPanel";

const lodash = makePackage({ tier: "act", severity: "critical" });

describe("ActNowPanel", () => {
  it("lists the urgent findings with their project, and opens one", async () => {
    const onOpen = vi.fn();
    const { user } = renderWithBoard(<ActNowPanel rows={[lodash]} total={4} newKeys={new Set([lodash.key])} onOpen={onOpen} onShowAll={vi.fn()} />, {
      snapshot: makeSnapshot({ folders: [makeFolder()], packages: [lodash] }),
    });
    expect(screen.getByText("1 of 4 open findings")).toBeInTheDocument();
    const row = screen.getByRole("row", { name: /lodash/ });
    expect(row).toHaveTextContent("shop");
    expect(row).toHaveTextContent("New");
    await user.click(row);
    expect(onOpen).toHaveBeenCalledWith(lodash.key);
  });

  it("links to the whole board", async () => {
    const onShowAll = vi.fn();
    const { user } = renderWithBoard(<ActNowPanel rows={[lodash]} total={1} newKeys={new Set()} onOpen={vi.fn()} onShowAll={onShowAll} />);
    await user.click(screen.getByRole("button", { name: "All findings on the board" }));
    expect(onShowAll).toHaveBeenCalled();
  });

  it("says when there is nothing to act on", () => {
    renderWithBoard(<ActNowPanel rows={[]} total={0} newKeys={new Set()} onOpen={vi.fn()} onShowAll={vi.fn()} />);
    expect(screen.getByText("Nothing to act on")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
