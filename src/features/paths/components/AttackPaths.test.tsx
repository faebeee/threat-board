import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeAttackPath, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { AttackPaths } from "./AttackPaths";

describe("AttackPaths", () => {
  it("is hidden while there is none", () => {
    const { container } = renderWithBoard(<AttackPaths folderId={null} onOpen={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the steps in order, opens the finding behind one and names the fix", async () => {
    const onOpen = vi.fn();
    const { user } = renderWithBoard(<AttackPaths folderId={null} onOpen={onOpen} />, { snapshot: makeSnapshot({ attackPaths: [makeAttackPath()] }) });
    const steps = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(steps.map((s) => s.textContent)).toEqual([
      "Anyone can reach shop.example",
      "shop uses a vulnerable version of lodash",
      "The container runs as root",
    ]);
    expect(screen.getByText("Update lodash to 4.17.21")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "The container runs as root" }));
    expect(onOpen).toHaveBeenCalledWith({ kind: "risk", key: "/work/shop|risk|infra:docker-root" });
  });

  it("shows a few first, and only those of the chosen project", async () => {
    const attackPaths = [0, 1, 2, 3].map((n) => makeAttackPath({ id: `${n}` })).concat(makeAttackPath({ id: "x", folderId: "/work/docs" }));
    const { user } = renderWithBoard(<AttackPaths folderId="/work/shop" onOpen={() => {}} />, { snapshot: makeSnapshot({ attackPaths }) });
    expect(screen.getAllByRole("list", { name: "Steps" })).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Show all 4 paths" }));
    expect(screen.getAllByRole("list", { name: "Steps" })).toHaveLength(4);
  });
});
