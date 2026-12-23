import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makeSnapshot, makeSoftware } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { UnconnectedSoftware } from "./UnconnectedSoftware";

const shop = makeFolder();
const docs = makeFolder({ id: "/work/docs", name: "docs" });
const board = (folderId = "") => makeSnapshot({ folders: [shop, docs], software: { products: [makeSoftware({ folderId })], suggestions: [], catalog: [] } });

describe("UnconnectedSoftware", () => {
  it("is hidden once everything belongs to a project", () => {
    const { container } = renderWithBoard(<UnconnectedSoftware />, { snapshot: board("/work/shop") });
    expect(container).toBeEmptyDOMElement();
  });

  it("connects software to several projects, starting with the one in view", async () => {
    const connect = vi.spyOn(api, "connectSoftware").mockResolvedValue();
    const { user } = renderWithBoard(<UnconnectedSoftware folder={shop} />, { snapshot: board() });
    await user.click(screen.getByRole("button", { name: "Connect 1Password" }));
    expect(screen.getByRole("checkbox", { name: "shop" })).toBeChecked();
    await user.click(screen.getByRole("checkbox", { name: "docs" }));
    await user.click(screen.getByRole("button", { name: "Connect" }));
    expect(connect).toHaveBeenCalledWith("1password", ["/work/shop", "/work/docs"]);
  });

  it("stops tracking it after asking", async () => {
    const untrack = vi.spyOn(api, "untrackSoftware").mockResolvedValue();
    const { user } = renderWithBoard(<UnconnectedSoftware />, { snapshot: board() });
    await user.click(screen.getByRole("button", { name: "Stop tracking 1Password" }));
    await user.click(screen.getByRole("button", { name: "Stop tracking" }));
    expect(untrack).toHaveBeenCalledWith("", "1password");
  });
});
