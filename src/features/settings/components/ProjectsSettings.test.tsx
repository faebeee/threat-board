import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ProjectsSettings } from "./ProjectsSettings";

describe("ProjectsSettings", () => {
  it("lists projects, shows one and removes one after asking", async () => {
    const reveal = vi.spyOn(api, "reveal").mockResolvedValue();
    const remove = vi.spyOn(api, "removeFolder").mockResolvedValue();
    const onAdd = vi.fn();
    const broken = makeFolder({ id: "b", name: "broken", error: "Folder not found" });
    const { user } = renderWithBoard(<ProjectsSettings onAdd={onAdd} />, { snapshot: makeSnapshot({ folders: [makeFolder(), broken] }) });
    expect(screen.getByText("1 lockfile · 120 packages · scanned 5 minutes ago")).toBeInTheDocument();
    expect(screen.getByText("Folder not found")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Show" })[0]);
    expect(reveal).toHaveBeenCalledWith("/work/shop", "");
    await user.click(screen.getByRole("button", { name: "Remove broken" }));
    await user.click(screen.getByRole("button", { name: "Stop monitoring" }));
    expect(remove).toHaveBeenCalledWith("b");
    await user.click(screen.getByRole("button", { name: "Add project…" }));
    expect(onAdd).toHaveBeenCalled();
  });
});
