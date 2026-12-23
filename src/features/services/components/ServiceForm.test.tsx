import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ServiceForm } from "./ServiceForm";

const suggestions = [{ name: "Jira", url: "https://jira-software.status.atlassian.com" }];

describe("ServiceForm", () => {
  it("adds a service by address and clears the field", async () => {
    const add = vi.spyOn(api, "addService").mockResolvedValue();
    const { user } = renderWithBoard(<ServiceForm folderId={null} />);
    const field = screen.getByRole("textbox", { name: "Add a service" });
    await user.type(field, "status.acme.test{Enter}");
    expect(add).toHaveBeenCalledWith("status.acme.test", null);
    expect(field).toHaveValue("");
  });

  it("adds a common service to a project with one click", async () => {
    const add = vi.spyOn(api, "addService").mockResolvedValue();
    const { user } = renderWithBoard(<ServiceForm folderId="/work/shop" />, { snapshot: makeSnapshot({ services: { watched: [], suggestions } }) });
    await user.click(screen.getByRole("button", { name: "Add Jira" }));
    expect(add).toHaveBeenCalledWith("Jira", "/work/shop");
  });

  it("keeps the input and says why a page can't be watched", async () => {
    vi.spyOn(api, "addService").mockRejectedValue("example.com is not a status page the app can read");
    const { user } = renderWithBoard(<ServiceForm folderId={null} />);
    await user.type(screen.getByRole("textbox", { name: "Add a service" }), "example.com");
    await user.click(screen.getByRole("button", { name: "Add service" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("example.com is not a status page the app can read.");
    expect(screen.getByRole("textbox", { name: "Add a service" })).toHaveValue("example.com");
  });
});
