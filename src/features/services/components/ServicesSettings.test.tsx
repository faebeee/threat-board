import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeService, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ServicesSettings } from "./ServicesSettings";

const suggestions = [{ name: "Jira", url: "https://jira-software.status.atlassian.com" }];

describe("ServicesSettings", () => {
  it("adds a service by address and clears the field", async () => {
    const add = vi.spyOn(api, "addService").mockResolvedValue();
    const { user } = renderWithBoard(<ServicesSettings />);
    expect(screen.getByText("No service watched yet.")).toBeInTheDocument();
    const field = screen.getByRole("textbox", { name: "Add a service" });
    await user.type(field, "status.acme.test{Enter}");
    expect(add).toHaveBeenCalledWith("status.acme.test");
    expect(field).toHaveValue("");
  });

  it("adds a common service with one click", async () => {
    const add = vi.spyOn(api, "addService").mockResolvedValue();
    const { user } = renderWithBoard(<ServicesSettings />, { snapshot: makeSnapshot({ services: { watched: [], suggestions } }) });
    await user.click(screen.getByRole("button", { name: "Add Jira" }));
    expect(add).toHaveBeenCalledWith("Jira");
  });

  it("keeps the input and says why a page can't be watched", async () => {
    vi.spyOn(api, "addService").mockRejectedValue("example.com is not a status page the app can read");
    const { user } = renderWithBoard(<ServicesSettings />);
    await user.type(screen.getByRole("textbox", { name: "Add a service" }), "example.com");
    await user.click(screen.getByRole("button", { name: "Add service" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("example.com is not a status page the app can read.");
    expect(screen.getByRole("textbox", { name: "Add a service" })).toHaveValue("example.com");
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
