import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeEndpoint, makeFolder, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ProjectEndpoints } from "./ProjectEndpoints";

describe("ProjectEndpoints", () => {
  it("shows how each address is doing and removes one after asking", async () => {
    const remove = vi.spyOn(api, "removeEndpoint").mockResolvedValue();
    const { user } = renderWithBoard(<ProjectEndpoints folder={makeFolder()} />, {
      snapshot: makeSnapshot({ endpoints: [makeEndpoint(), makeEndpoint({ id: "o", name: "docs.example", folderId: "/work/docs" })] }),
    });
    const list = screen.getByRole("list", { name: "Watched addresses" });
    expect(list).toHaveTextContent("shop.example");
    expect(list).not.toHaveTextContent("docs.example");
    expect(list).toHaveTextContent("Up · 120 ms");
    await user.click(screen.getByRole("button", { name: "Remove shop.example" }));
    expect(remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(remove).toHaveBeenCalledWith("https://shop.example/");
  });

  it("says when nothing is watched, and offers to add an address", () => {
    renderWithBoard(<ProjectEndpoints folder={makeFolder()} />);
    expect(screen.getByText("No address watched yet.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Address" })).toBeInTheDocument();
  });
});
