import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { PackageRow } from "@/shared/api";
import { makeFinding, makePackage } from "@/test/fixtures";
import { PackageTableRow, type PackageTableRowProps } from "./PackageTableRow";

function setup(row: PackageRow, props: Partial<PackageTableRowProps> = {}) {
  const onOpen = vi.fn();
  render(
    <table>
      <tbody>
        <PackageTableRow row={row} isNew={false} selected={false} onOpen={onOpen} {...props} />
      </tbody>
    </table>,
  );
  return { onOpen, row: screen.getByRole("row") };
}

describe("PackageTableRow", () => {
  it("shows the package, the fix, the worst advisory and how it is reached", () => {
    const { row } = setup(makePackage({ tier: "act", severity: "critical", importCount: 3 }));
    expect(screen.getByRole("rowheader")).toHaveTextContent("lodash");
    expect(screen.getByRole("rowheader")).toHaveTextContent("npm · package-lock.json");
    expect(row).toHaveTextContent("4.17.15 → 4.17.21");
    expect(row).toHaveTextContent("CRIT 7.2");
    expect(row).toHaveTextContent("CVE-2021-23337");
    expect(row).toHaveTextContent("direct3 imports");
    expect(row).toHaveAttribute("data-tier", "act");
  });

  it("counts further advisories and says when there is no fix", () => {
    const { row } = setup(makePackage({ fix: null, advisories: [makeFinding(), makeFinding({ id: "B" })] }));
    expect(row).toHaveTextContent("+1");
    expect(row).toHaveTextContent("no fix");
  });

  it("tells transitive and dev packages apart, and untraced imports", () => {
    const { row } = setup(makePackage({ direct: false, dev: true, importCount: 0, traceable: false }));
    expect(row).toHaveTextContent("dev");
    expect(row).not.toHaveTextContent("not imported");
  });

  it("warns about exploited and malicious packages", () => {
    setup(makePackage({ exploited: true }));
    expect(screen.getByText("Exploited in attacks ·")).toBeInTheDocument();
  });

  it("says to remove a malicious package", () => {
    setup(makePackage({ malware: true, fix: null }));
    expect(screen.getByText("remove")).toBeInTheDocument();
    expect(screen.getByText("Malicious package")).toBeInTheDocument();
  });

  it("marks new and selected rows, names the project and opens", async () => {
    const { row, onOpen } = setup(makePackage(), { isNew: true, selected: true, folderName: "shop" });
    expect(screen.getByText("New")).toBeInTheDocument();
    expect(row).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("cell", { name: "shop" })).toBeInTheDocument();
    await userEvent.setup().click(row);
    expect(onOpen).toHaveBeenCalled();
  });
});
