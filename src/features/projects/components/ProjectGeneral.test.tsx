import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makeSnapshot, NOW } from "@/test/fixtures";
import { openUrl, saveDialog } from "@/test/tauri";
import { renderWithBoard } from "@/test/render";
import { ProjectGeneral } from "./ProjectGeneral";

const shop = makeFolder();

describe("ProjectGeneral", () => {
  it("renames the project, and an empty name brings its own back", async () => {
    const update = vi.spyOn(api, "updateProject").mockResolvedValue();
    const { user } = renderWithBoard(<ProjectGeneral folder={shop} onRemoved={() => {}} />);
    const name = screen.getByRole("textbox", { name: "Name" });
    expect(screen.getByRole("button", { name: "Save name" })).toBeDisabled();
    await user.clear(name);
    await user.type(name, "Web shop{Enter}");
    expect(update).toHaveBeenCalledWith(shop.id, { name: "Web shop", importance: "normal", checks: shop.checks });
    await user.clear(name);
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(update).toHaveBeenLastCalledWith(shop.id, expect.objectContaining({ name: "" }));
    expect(name).toHaveValue("shop");
  });

  it("says why a name was refused", async () => {
    vi.spyOn(api, "updateProject").mockRejectedValue("Another project is already called docs");
    const { user } = renderWithBoard(<ProjectGeneral folder={shop} onRemoved={() => {}} />);
    await user.type(screen.getByRole("textbox", { name: "Name" }), "s{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Another project is already called docs.");
  });

  it("sets the importance and shows the folder", async () => {
    const update = vi.spyOn(api, "updateProject").mockResolvedValue();
    const reveal = vi.spyOn(api, "reveal").mockResolvedValue();
    const { user } = renderWithBoard(<ProjectGeneral folder={shop} onRemoved={() => {}} />);
    expect(screen.getByRole("button", { name: "Normal" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Critical" }));
    expect(update).toHaveBeenCalledWith(shop.id, { name: "shop", importance: "critical", checks: shop.checks });
    await user.click(screen.getByRole("button", { name: "Show in Finder" }));
    expect(reveal).toHaveBeenCalledWith(shop.id, "");
  });

  it("says how far back the history goes, and exports a report to the chosen file", async () => {
    const exportReport = vi.spyOn(api, "exportReport").mockResolvedValue();
    const histories = [{ folderId: shop.id, built: NOW, commits: 3, since: NOW - 86400, error: null }];
    const { user } = renderWithBoard(<ProjectGeneral folder={shop} onRemoved={() => {}} />, { snapshot: makeSnapshot({ histories }) });
    expect(screen.getByText("1 lockfile · 120 packages · scanned 5 minutes ago")).toBeInTheDocument();
    expect(screen.getByText("3 lockfile changes in the git history since Dec 17, 2026")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Export decisions (OpenVEX)…" }));
    expect(saveDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: "shop.vex.json" }));
    expect(exportReport).not.toHaveBeenCalled();
    saveDialog.mockResolvedValueOnce("/Users/me/shop.cdx.json");
    await user.click(screen.getByRole("button", { name: "Export SBOM (CycloneDX)…" }));
    expect(await screen.findByText("Saved shop.cdx.json")).toBeInTheDocument();
    expect(exportReport).toHaveBeenCalledWith(shop.id, "cyclonedx", "/Users/me/shop.cdx.json");
  });

  it("opens a renamed repository by its address, and says its copy is deleted with it", async () => {
    const remove = vi.spyOn(api, "removeFolder").mockResolvedValue();
    const onRemoved = vi.fn();
    const repo = makeFolder({
      id: "github:acme/shop",
      name: "Web shop",
      ownName: "acme/shop",
      remote: { repo: "acme/shop", branch: "main", private: true, head: "abc", fetched: NOW },
    });
    const { user } = renderWithBoard(<ProjectGeneral folder={repo} onRemoved={onRemoved} />, { snapshot: makeSnapshot({ folders: [repo] }) });
    expect(screen.getByText("github.com/acme/shop · main")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open on GitHub" }));
    expect(openUrl).toHaveBeenCalledWith("https://github.com/acme/shop");
    await user.click(screen.getByRole("button", { name: "Remove Web shop…" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("The app's copy of the repository is deleted.");
    await user.click(screen.getByRole("button", { name: "Stop monitoring" }));
    expect(remove).toHaveBeenCalledWith("github:acme/shop");
    await vi.waitFor(() => expect(onRemoved).toHaveBeenCalled());
  });
});
