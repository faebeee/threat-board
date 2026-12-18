import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { makeFolder } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ScanMeta } from "./ScanMeta";

it("ScanMeta sums up the last scan of the projects in view", () => {
  renderWithBoard(<ScanMeta folders={[makeFolder(), makeFolder({ lastScan: 0, packageCount: 1 })]} />);
  expect(screen.getByText(/Scanned/)).toHaveTextContent("Scanned 5 minutes ago · 121 dependencies · 2 lockfiles");
});
