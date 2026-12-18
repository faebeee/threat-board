import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type PackageRow } from "@/shared/api";
import { makeFinding, makeFolder, makePackage, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { PackageSheet } from "./PackageSheet";

function setup(row: PackageRow) {
  vi.spyOn(api, "fixPlan").mockResolvedValue({ title: "Update", command: "npm install lodash@4.17.21", steps: [], tests: null, blocked: null });
  const dismiss = vi.spyOn(api, "dismiss").mockResolvedValue();
  const restore = vi.spyOn(api, "restore").mockResolvedValue();
  const removeFolder = vi.spyOn(api, "removeFolder").mockResolvedValue();
  const onClose = vi.fn();
  const view = renderWithBoard(<PackageSheet row={row} onClose={onClose} />, { snapshot: makeSnapshot({ packages: [row] }) });
  return { ...view, dismiss, restore, removeFolder, onClose };
}

const kev = { name: "lodash", description: "", added: "2025-01-02", ransomware: true };
const row = makePackage({
  tier: "act",
  advisories: [
    makeFinding({ id: "A", cve: "CVE-1", kev }),
    makeFinding({ id: "B", cve: "CVE-2" }),
    makeFinding({ id: "C", cve: "CVE-3", dismissed: "Wrong match" }),
  ],
  imports: [{ path: "src/a.ts", line: 4, test: true }],
  importCount: 3,
});

describe("PackageSheet", () => {
  it("shows the facts, the fix and every advisory", async () => {
    setup(row);
    expect(screen.getByRole("dialog", { name: "lodash" })).toBeInTheDocument();
    expect(screen.getByText("Act now")).toBeInTheDocument();
    expect(screen.getByText("Update to 4.17.21 or later")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "src/a.ts:4 (test)" })).toBeInTheDocument();
    expect(screen.getByText("and 2 more")).toBeInTheDocument();
    expect(screen.getByText("Exploited in attacks, listed by CISA on 2025-01-02. Used in ransomware campaigns")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2 advisories" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Dismissed" })).toBeInTheDocument();
    expect(await screen.findByText("npm install lodash@4.17.21")).toBeInTheDocument();
  });

  it("dismisses one advisory, all of them, or restores one", async () => {
    const { user, dismiss, restore } = setup(row);
    await user.selectOptions(screen.getByRole("combobox", { name: "Dismiss CVE-1" }), "Accepted risk");
    await user.click(within(screen.getByRole("group", { name: "Dismiss CVE-1" })).getByRole("button", { name: "Dismiss" }));
    expect(dismiss).toHaveBeenLastCalledWith(row.key, ["A"], { reason: "Accepted risk", status: "accepted", reviewDays: 90 });
    await user.selectOptions(screen.getByRole("combobox", { name: "Dismiss all" }), "Our code doesn't reach it");
    await user.click(screen.getByRole("button", { name: "Dismiss all" }));
    expect(dismiss).toHaveBeenLastCalledWith(row.key, ["A", "B"], { reason: "Our code doesn't reach it", status: "not_reachable", reviewDays: 90 });
    await user.click(screen.getByRole("button", { name: "Restore" }));
    expect(restore).toHaveBeenLastCalledWith(row.key, ["C"]);
  });

  it("asks before it stops monitoring the project", async () => {
    const { user, removeFolder } = setup(row);
    await user.click(screen.getByRole("button", { name: "Stop monitoring shop" }));
    expect(screen.getByRole("dialog", { name: "Stop monitoring shop?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop monitoring" }));
    expect(removeFolder).toHaveBeenCalledWith(makeFolder().id);
  });

  it("explains a package that is not imported", () => {
    setup(makePackage({ importCount: 0, traceable: true }));
    expect(screen.getByText(/No import found in this folder's source files/)).toBeInTheDocument();
  });

  it("explains a package whose imports can't be traced", () => {
    setup(makePackage({ name: "actions/checkout", importCount: 0, traceable: false, ecosystem: "GitHub Actions" }));
    expect(screen.getByText("Runs in your workflows")).toBeInTheDocument();
  });

  it("offers no fix to apply for a malicious package", () => {
    setup(makePackage({ malware: true }));
    expect(screen.getByText("Remove this package")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Apply the fix" })).toBeNull();
    expect(api.fixPlan).not.toHaveBeenCalled();
  });

  it("names this computer for a globally installed tool, which no project owns", () => {
    setup(makePackage({ key: "this-computer|npm|lodash", folderId: "this-computer" }));
    expect(screen.getByText("This computer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Stop monitoring/ })).toBeNull();
  });
});
