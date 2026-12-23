import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeService, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ServicesSettings } from "./ServicesSettings";

describe("ServicesSettings", () => {
  it("chooses the projects of a service, or none", async () => {
    const set = vi.spyOn(api, "setServiceProjects").mockResolvedValue();
    const watched = [makeService({ folderIds: ["/work/shop"] }), makeService({ id: "npm", name: "npm" })];
    const { user } = renderWithBoard(<ServicesSettings />, { snapshot: makeSnapshot({ services: { watched, suggestions: [] } }) });
    const rows = screen.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("shop");
    expect(rows[1]).toHaveTextContent("No project");
    await user.click(screen.getByRole("button", { name: "Choose the projects of GitHub" }));
    await user.click(screen.getByRole("checkbox", { name: "shop" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(set).toHaveBeenCalledWith("github", []);
  });

  it("shows how each service is doing and removes one after asking", async () => {
    const remove = vi.spyOn(api, "removeService").mockResolvedValue();
    const watched = [makeService(), makeService({ id: "npm", name: "npm", status: "major", summary: "Partial System Outage" })];
    const { user } = renderWithBoard(<ServicesSettings />, { snapshot: makeSnapshot({ services: { watched, suggestions: [] } }) });
    expect(screen.getByText("All Systems Operational")).toBeInTheDocument();
    expect(screen.getByText("Partial System Outage")).toHaveClass("error-text");
    await user.click(screen.getByRole("button", { name: "Remove npm" }));
    expect(remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(remove).toHaveBeenCalledWith("npm");
  });
});
