import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { HistoryView } from "./HistoryView";

describe("HistoryView", () => {
  it("searches the lockfile history and shows the answer", async () => {
    const exposure = vi.spyOn(api, "exposure").mockResolvedValue({ hits: [], searched: [{ folderId: "/work/shop", commits: 2, since: NOW, error: null }] });
    const { user } = renderWithBoard(<HistoryView />, { snapshot: makeSnapshot() });
    await user.type(screen.getByRole("textbox", { name: "Package" }), "event-stream");
    await user.selectOptions(screen.getByRole("combobox", { name: "Ecosystem" }), "npm");
    await user.type(screen.getByRole("textbox", { name: "Versions" }), "3.3.6");
    await user.click(screen.getByRole("button", { name: "Search history" }));
    expect(exposure).toHaveBeenCalledWith({ name: "event-stream", ecosystem: "npm", versions: "3.3.6", from: null, to: null });
    expect(await screen.findByRole("status")).toHaveTextContent("Not found in the lockfiles of 1 project");
  });

  it("needs a package name", async () => {
    const exposure = vi.spyOn(api, "exposure");
    const { user } = renderWithBoard(<HistoryView />, { snapshot: makeSnapshot() });
    await user.click(screen.getByRole("button", { name: "Search history" }));
    expect(exposure).not.toHaveBeenCalled();
  });

  it("says how far back each project goes", () => {
    const other = makeFolder({ id: "/work/other", name: "other" });
    const histories = [{ folderId: "/work/shop", built: NOW, commits: 0, since: 0, error: "Not in a git repository" }];
    renderWithBoard(<HistoryView />, { snapshot: makeSnapshot({ folders: [makeFolder(), other], histories }) });
    expect(screen.getByText(": Not in a git repository", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(": Not read yet", { exact: false })).toBeInTheDocument();
  });
});
