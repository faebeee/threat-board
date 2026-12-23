import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makeService, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ProjectServices } from "./ProjectServices";

const shop = makeFolder();
const docs = makeFolder({ id: "/work/docs", name: "docs" });

describe("ProjectServices", () => {
  it("disconnects a service from this project only, and connects one that is watched already", async () => {
    const set = vi.spyOn(api, "setServiceProjects").mockResolvedValue();
    const watched = [makeService({ folderIds: [shop.id, docs.id] }), makeService({ id: "npm", name: "npm", folderIds: [docs.id] })];
    const { user } = renderWithBoard(<ProjectServices folder={shop} onAll={() => {}} />, {
      snapshot: makeSnapshot({ folders: [shop, docs], services: { watched, suggestions: [] } }),
    });
    expect(screen.getByRole("list", { name: "Services of shop" })).toHaveTextContent("Also used by docs");
    await user.click(screen.getByRole("button", { name: "Disconnect GitHub" }));
    expect(set).toHaveBeenLastCalledWith("github", [docs.id]);
    await user.click(screen.getByRole("button", { name: "Connect npm" }));
    expect(set).toHaveBeenLastCalledWith("npm", [docs.id, shop.id]);
  });

  it("adds a service to the project, and opens the list of all", async () => {
    const add = vi.spyOn(api, "addService").mockResolvedValue();
    const onAll = vi.fn();
    const { user } = renderWithBoard(<ProjectServices folder={shop} onAll={onAll} />);
    expect(screen.getByText("No service connected yet.")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Add a service" }), "status.acme.test{Enter}");
    expect(add).toHaveBeenCalledWith("status.acme.test", shop.id);
    await user.click(screen.getByRole("button", { name: "Manage all services" }));
    expect(onAll).toHaveBeenCalled();
  });
});
