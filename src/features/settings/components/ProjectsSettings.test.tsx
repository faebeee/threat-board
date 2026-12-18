import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makeSnapshot, NOW } from "@/test/fixtures";
import { openUrl, saveDialog } from "@/test/tauri";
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
    await user.click(screen.getByRole("button", { name: "Add folder…" }));
    expect(onAdd).toHaveBeenCalled();
  });

  it("says how far back the history goes, and exports a report to the chosen file", async () => {
    const exportReport = vi.spyOn(api, "exportReport").mockResolvedValue();
    const histories = [{ folderId: "/work/shop", built: NOW, commits: 3, since: NOW - 86400, error: null }];
    const { user } = renderWithBoard(<ProjectsSettings onAdd={() => {}} />, { snapshot: makeSnapshot({ histories }) });
    expect(screen.getByText("3 lockfile changes in the git history since Dec 17, 2026")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Export shop" }));
    await user.click(screen.getByRole("menuitem", { name: "Decisions on findings (OpenVEX)…" }));
    expect(saveDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: "shop.vex.json" }));
    expect(exportReport).not.toHaveBeenCalled();

    saveDialog.mockResolvedValueOnce("/Users/me/shop.cdx.json");
    await user.click(screen.getByRole("button", { name: "Export shop" }));
    await user.click(screen.getByRole("menuitem", { name: "SBOM with vulnerabilities (CycloneDX)…" }));
    expect(await screen.findByText("Saved shop.cdx.json")).toBeInTheDocument();
    expect(exportReport).toHaveBeenCalledWith("/work/shop", "cyclonedx", "/Users/me/shop.cdx.json");
  });

  it("shows a GitHub repository by name and branch, opens it on GitHub, and says its copy is deleted", async () => {
    const remove = vi.spyOn(api, "removeFolder").mockResolvedValue();
    const repo = makeFolder({
      id: "github:acme/shop",
      name: "acme/shop",
      path: "/data/repos/acme__shop",
      remote: { repo: "acme/shop", branch: "main", private: true, head: "abc", fetched: NOW },
    });
    const { user } = renderWithBoard(<ProjectsSettings onAdd={() => {}} />, { snapshot: makeSnapshot({ folders: [repo] }) });
    expect(screen.getByText("github.com/acme/shop · main")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open acme/shop on GitHub" }));
    expect(openUrl).toHaveBeenCalledWith("https://github.com/acme/shop");
    await user.click(screen.getByRole("button", { name: "Remove acme/shop" }));
    expect(screen.getByText(/the app's copy of the repository is deleted/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop monitoring" }));
    expect(remove).toHaveBeenCalledWith("github:acme/shop");
  });
});
