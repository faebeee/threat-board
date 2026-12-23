import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { EndpointForm } from "./EndpointForm";

const snapshot = makeSnapshot({ folders: [makeFolder(), makeFolder({ id: "/work/docs", name: "docs" })] });

describe("EndpointForm", () => {
  it("asks for confirmation that the address is yours before it adds it", async () => {
    const add = vi.spyOn(api, "addEndpoint").mockResolvedValue();
    const { user } = renderWithBoard(<EndpointForm folderId="/work/docs" />, { snapshot });
    const address = screen.getByRole("textbox", { name: "Address" });
    await user.type(address, "docs.example");
    await user.click(screen.getByRole("button", { name: "Watch this address" }));
    expect(add).not.toHaveBeenCalled();

    await user.type(screen.getByRole("textbox", { name: /Expected status/ }), "401");
    await user.type(screen.getByRole("textbox", { name: /Expected text/ }), "Sign in");
    await user.click(screen.getByRole("checkbox", { name: /This address is mine/ }));
    await user.click(screen.getByRole("button", { name: "Watch this address" }));
    expect(add).toHaveBeenCalledWith({ url: "docs.example", folderId: "/work/docs", name: "", expectStatus: 401, expectText: "Sign in", own: true });
    expect(address).toHaveValue("");
  });

  it("keeps the input and says why an address can't be watched", async () => {
    vi.spyOn(api, "addEndpoint").mockRejectedValue("This address is already watched");
    const { user } = renderWithBoard(<EndpointForm folderId="/work/docs" />, { snapshot });
    await user.type(screen.getByRole("textbox", { name: "Address" }), "shop.example");
    await user.click(screen.getByRole("checkbox", { name: /This address is mine/ }));
    await user.click(screen.getByRole("button", { name: "Watch this address" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This address is already watched.");
    expect(screen.getByRole("textbox", { name: "Address" })).toHaveValue("shop.example");
  });
});
