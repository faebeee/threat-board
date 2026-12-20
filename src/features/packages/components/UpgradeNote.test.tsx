import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Upgrade } from "@/shared/api";
import { renderWithBoard } from "@/test/render";
import { openUrl } from "@/test/tauri";
import { UpgradeNote } from "./UpgradeNote";

const major: Upgrade = { from: "14.1.0", to: "15.0.3", kind: "major", breaking: true, latest: "15.2.0", notes: "https://github.com/vercel/next.js/releases" };
const patch: Upgrade = { from: "4.17.15", to: "4.17.21", kind: "patch", breaking: false, latest: null, notes: "" };

describe("UpgradeNote", () => {
  it("warns that a major upgrade may break things, names the newest release and opens the release notes", async () => {
    const { user } = renderWithBoard(<UpgradeNote upgrade={major} />);
    expect(screen.getByText(/Major upgrade from 14\.1\.0, which may break things/)).toBeInTheDocument();
    expect(screen.getByText(/run your tests before you merge\. 15\.2\.0 is the newest release/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Release notes" }));
    expect(openUrl).toHaveBeenCalledWith(major.notes);
  });

  it("calls a patch upgrade safe, without a link when there are no notes", () => {
    renderWithBoard(<UpgradeNote upgrade={patch} />);
    expect(screen.getByText(/Patch upgrade from 4\.17\.15/)).toBeInTheDocument();
    expect(screen.getByText(/should not change how the package behaves/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("fits a table cell when compact", () => {
    const { rerender } = renderWithBoard(<UpgradeNote upgrade={major} compact />);
    expect(screen.getByText("major upgrade · may break")).toBeInTheDocument();
    rerender(<UpgradeNote upgrade={patch} compact />);
    expect(screen.getByText("patch upgrade")).toBeInTheDocument();
  });
});
