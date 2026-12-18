import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeSnapshot, makeSource } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { SourcesSettings } from "./SourcesSettings";

describe("SourcesSettings", () => {
  it("adds a source and clears the field", async () => {
    const add = vi.spyOn(api, "addSource").mockResolvedValue();
    const { user } = renderWithBoard(<SourcesSettings />);
    const field = screen.getByRole("textbox", { name: "Add a source" });
    await user.type(field, "krebsonsecurity.com{Enter}");
    expect(add).toHaveBeenCalledWith("krebsonsecurity.com");
    expect(field).toHaveValue("");
  });

  it("keeps the input and shows the error when a source can't be added", async () => {
    vi.spyOn(api, "addSource").mockRejectedValue("No feed found at that address");
    const { user } = renderWithBoard(<SourcesSettings />);
    await user.type(screen.getByRole("textbox", { name: "Add a source" }), "example.com");
    await user.click(screen.getByRole("button", { name: "Add source" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No feed found at that address.");
    expect(screen.getByRole("textbox", { name: "Add a source" })).toHaveValue("example.com");
  });

  it("pauses, describes and removes sources", async () => {
    const toggle = vi.spyOn(api, "toggleSource").mockResolvedValue();
    const remove = vi.spyOn(api, "removeSource").mockResolvedValue();
    const failing = makeSource({ id: "bad", name: "Broken feed", error: "HTTP 404" });
    const { user } = renderWithBoard(<SourcesSettings />, { snapshot: makeSnapshot({ sources: [makeSource(), failing] }) });
    expect(screen.getByText("Read 10 minutes ago")).toBeInTheDocument();
    expect(screen.getByText("HTTP 404")).toHaveClass("error-text");
    await user.click(screen.getByRole("checkbox", { name: "Read Security News" }));
    expect(toggle).toHaveBeenCalledWith("rss:feed", false);
    await user.click(screen.getByRole("button", { name: "Remove Broken feed" }));
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(remove).toHaveBeenCalledWith("bad");
  });

  it("saves and removes the X token", async () => {
    const setToken = vi.spyOn(api, "setXToken").mockResolvedValue();
    const { user, rerenderWith } = renderWithBoard(<SourcesSettings />);
    await user.type(screen.getByLabelText("X bearer token"), "secret-token");
    await user.click(screen.getByRole("button", { name: "Save token" }));
    expect(setToken).toHaveBeenCalledWith("secret-token");
    rerenderWith(makeSnapshot({ hasXToken: true }));
    expect(screen.getByText("A token is saved in your keychain.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove token" }));
    expect(setToken).toHaveBeenLastCalledWith("");
  });
});
