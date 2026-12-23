import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeEndpoint, makeFolder, makeService, makeSnapshot, makeSoftware } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ProjectSettingsPage, type ProjectSettingsPageProps } from "./ProjectSettingsPage";

const shop = makeFolder();
const docs = makeFolder({ id: "/work/docs", name: "docs" });
const snapshot = makeSnapshot({
  folders: [shop, docs],
  software: { products: [makeSoftware(), makeSoftware({ folderId: docs.id })], suggestions: [], catalog: [] },
  services: { watched: [makeService({ folderIds: [shop.id, docs.id] }), makeService({ id: "npm" })], suggestions: [] },
  endpoints: [makeEndpoint()],
});

function setup(props: Partial<ProjectSettingsPageProps> = {}) {
  const handlers = { onTab: vi.fn(), onScope: vi.fn(), onOpenProject: vi.fn(), onGeneralChecks: vi.fn(), onAllServices: vi.fn(), onRemoved: vi.fn() };
  return { ...handlers, ...renderWithBoard(<ProjectSettingsPage folder={shop} tab="general" {...handlers} {...props} />, { snapshot }) };
}

describe("ProjectSettingsPage", () => {
  it("counts what belongs to the project and switches sections", async () => {
    const { user, onTab, onOpenProject } = setup();
    const nav = screen.getByRole("navigation", { name: "Settings of shop" });
    expect([...nav.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Open shop", "General", "Checks", "Software1", "Services1", "Endpoints1"]);
    expect(screen.getByRole("region", { name: "General" })).toHaveTextContent("Importance");
    await user.click(screen.getByRole("button", { name: /^Software/ }));
    expect(onTab).toHaveBeenCalledWith("software");
    await user.click(screen.getByRole("button", { name: "Open shop" }));
    expect(onOpenProject).toHaveBeenCalledWith(shop.id);
  });

  it.each([
    ["checks", "Checks", "Risky patterns in the code"],
    ["software", "Software", "1Password"],
    ["services", "Services", "Also used by docs"],
    ["endpoints", "Endpoints", "shop.example"],
  ] as const)("has a section for %s", (tab, name, text) => {
    setup({ tab });
    expect(screen.getByRole("region", { name })).toHaveTextContent(text);
  });

  it("asks which project when none is in view", async () => {
    const { user, onScope } = setup({ folder: null });
    await user.click(screen.getByRole("button", { name: "docs" }));
    expect(onScope).toHaveBeenCalledWith(docs.id);
  });
});
