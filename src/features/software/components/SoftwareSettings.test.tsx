import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type CatalogProduct } from "@/shared/api";
import { makeSettings, makeSnapshot, makeSoftware } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { SoftwareSettings } from "./SoftwareSettings";

const catalog: CatalogProduct[] = [
  { id: "1password", name: "1Password", kind: "app", names: ["AgileBits"] },
  { id: "docker", name: "Docker Engine", kind: "tool", names: ["Docker"] },
  { id: "docker-desktop", name: "Docker Desktop", kind: "app", names: [] },
];
const board = (o: Partial<ReturnType<typeof makeSnapshot>["software"]> = {}, settings = makeSettings()) =>
  makeSnapshot({ settings, software: { products: [], suggestions: [], catalog, ...o } });

describe("SoftwareSettings", () => {
  it("tracks software from the catalog", async () => {
    const track = vi.spyOn(api, "trackSoftware").mockResolvedValue("docker-desktop");
    const { user } = renderWithBoard(<SoftwareSettings />, { snapshot: board() });
    await user.type(screen.getByRole("textbox", { name: "Track software" }), "docker");
    expect(screen.getByRole("list", { name: "Matching software" })).toHaveTextContent("Docker Engine");
    await user.click(screen.getByRole("button", { name: "Track Docker Desktop" }));
    expect(track).toHaveBeenCalledWith({ catalog: "docker-desktop", name: "", names: [], version: "", scope: "computer" });
    expect(screen.getByRole("textbox", { name: "Track software" })).toHaveValue("");
  });

  it("tracks the exact match on Enter, and other software by name", async () => {
    const track = vi.spyOn(api, "trackSoftware").mockResolvedValue("x");
    const { user } = renderWithBoard(<SoftwareSettings />, { snapshot: board() });
    await user.type(screen.getByRole("textbox", { name: "Track software" }), "agilebits{Enter}");
    expect(track).toHaveBeenLastCalledWith(expect.objectContaining({ catalog: "1password" }));
    await user.type(screen.getByRole("textbox", { name: "Track software" }), "Acme VPN");
    await user.click(screen.getByRole("button", { name: "Track “Acme VPN” by name" }));
    expect(track).toHaveBeenLastCalledWith(expect.objectContaining({ catalog: "", name: "Acme VPN" }));
  });

  it("shows why software could not be tracked", async () => {
    vi.spyOn(api, "trackSoftware").mockRejectedValue("1Password is already in your software");
    const { user } = renderWithBoard(<SoftwareSettings />, { snapshot: board() });
    await user.type(screen.getByRole("textbox", { name: "Track software" }), "1password{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("1Password is already in your software.");
  });

  it("lists tracked software and stops tracking after confirming", async () => {
    const untrack = vi.spyOn(api, "untrackSoftware").mockResolvedValue();
    const { user } = renderWithBoard(<SoftwareSettings />, { snapshot: board({ products: [makeSoftware()] }) });
    expect(screen.getByRole("list", { name: "Tracked software" })).toHaveTextContent("1Password");
    await user.type(screen.getByRole("textbox", { name: "Track software" }), "1pass");
    expect(screen.queryByRole("button", { name: "Track 1Password" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop tracking 1Password" }));
    await user.click(screen.getByRole("button", { name: "Stop tracking" }));
    expect(untrack).toHaveBeenCalledWith("1password");
  });

  it("takes up or sets aside what was found", async () => {
    const track = vi.spyOn(api, "trackSoftware").mockResolvedValue("docker");
    const ignore = vi.spyOn(api, "ignoreSoftware").mockResolvedValue();
    const suggestions = [{ id: "docker", name: "Docker Engine", kind: "tool" as const, version: "27.1.1", place: "docker", projects: ["/work/shop"] }];
    const { user } = renderWithBoard(<SoftwareSettings />, { snapshot: board({ suggestions }, makeSettings({ machine: false })) });
    expect(screen.getByText("Found as docker · Used in 1 project")).toBeInTheDocument();
    expect(screen.getByText(/Turn on the check of this computer/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Track Docker Engine" }));
    expect(track).toHaveBeenCalledWith(expect.objectContaining({ catalog: "docker" }));
    await user.click(screen.getByRole("button", { name: "Don't suggest Docker Engine" }));
    expect(ignore).toHaveBeenCalledWith("docker");
  });

  it("turns the NVD lookup on", async () => {
    const save = vi.spyOn(api, "setSettings").mockResolvedValue();
    const { user } = renderWithBoard(<SoftwareSettings />, { snapshot: board() });
    await user.click(screen.getByRole("checkbox", { name: /National Vulnerability Database/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ nvd: true }));
  });
});
