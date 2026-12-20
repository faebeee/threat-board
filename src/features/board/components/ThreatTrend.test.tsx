import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { saveDialog } from "@/test/tauri";
import { ThreatTrend } from "./ThreatTrend";

const shop = makeFolder();
const docs = makeFolder({ id: "/work/docs", name: "docs" });
const level = { act: 0, critical: 0, high: 0, moderate: 0, low: 0 };

function setup() {
  vi.spyOn(api, "threatHistory").mockResolvedValue([
    { folderId: shop.id, points: [{ ...level, at: NOW - 10 * 86_400, level: "guarded", why: "1 lower-risk finding open", low: 1 }] },
    { folderId: docs.id, points: [{ ...level, at: NOW - 2 * 86_400, level: "elevated", why: "1 package needs action", act: 1, high: 1 }] },
  ]);
  return renderWithBoard(<ThreatTrend />, { snapshot: makeSnapshot({ folders: [shop, docs] }) });
}

describe("ThreatTrend", () => {
  it("charts all projects together, naming the project behind each change", async () => {
    setup();
    expect(
      await screen.findByRole("img", { name: /^Threat level of all projects over the last 30 days: Elevated for 2 days, Guarded for 8 days\./ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^Open findings of all projects .* 1 at the start, 2 now, at most 2\./ })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").find((li) => li.closest("ol"))).toHaveTextContent("Guarded → Elevated · docs: 1 package needs action");
  });

  it("saves the weekly report where the user chooses", async () => {
    const save = vi.spyOn(api, "saveWeeklyReport").mockResolvedValue();
    saveDialog.mockResolvedValue("/Users/me/report.md");
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Save weekly report" }));
    expect(saveDialog).toHaveBeenCalledWith({
      defaultPath: expect.stringMatching(/^security-report-\d{4}-\d{2}-\d{2}\.md$/) as unknown,
      filters: [{ name: "Markdown", extensions: ["md"] }],
    });
    expect(save).toHaveBeenCalledWith("/Users/me/report.md");
    expect(await screen.findByText("Saved report.md")).toBeInTheDocument();
  });

  it("saves nothing when the dialog is cancelled", async () => {
    const save = vi.spyOn(api, "saveWeeklyReport").mockResolvedValue();
    saveDialog.mockResolvedValue(null);
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Save weekly report" }));
    expect(save).not.toHaveBeenCalled();
  });
});
