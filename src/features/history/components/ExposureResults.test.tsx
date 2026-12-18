import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ExposureResults } from "./ExposureResults";

const searched = [{ folderId: "/work/shop", commits: 4, since: NOW - 86400, error: null }];

describe("ExposureResults", () => {
  it("lists each time a version was in a lockfile", () => {
    const hits = [
      { folderId: "/work/shop", ecosystem: "npm", name: "evil", version: "1.0.0", lockfile: "package-lock.json", from: NOW - 86400, until: 0, script: true },
    ];
    renderWithBoard(<ExposureResults answer={{ hits, searched }} />, { snapshot: makeSnapshot() });
    expect(screen.getByRole("status")).toHaveTextContent("Found in 1 project, and still installed in 1.");
    const row = screen.getByRole("row", { name: /shop/ });
    expect(within(row).getByText("evil 1.0.0")).toBeInTheDocument();
    expect(within(row).getByText("Since Dec 17, 2026, still there")).toBeInTheDocument();
    expect(within(row).getByText("Runs a script")).toBeInTheDocument();
  });

  it("says plainly when nothing was found", () => {
    renderWithBoard(<ExposureResults answer={{ hits: [], searched }} />, { snapshot: makeSnapshot() });
    expect(screen.getByRole("status")).toHaveTextContent("Not found in the lockfiles of 1 project, as far back as their history goes.");
    expect(screen.queryByRole("table")).toBeNull();
  });
});
