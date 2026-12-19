import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeFolder, makePackage } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { sharedFixes } from "../model/projects";
import { SharedFixes } from "./SharedFixes";

const web = makeFolder({ id: "/w/acme-web", name: "acme-web" });
const docs = makeFolder({ id: "/w/docs", name: "docs" });
const api = makeFolder({ id: "/w/api", name: "api" });

describe("SharedFixes", () => {
  it("lists each shared package against the projects that have it, and opens it", async () => {
    const rows = [
      makePackage({ folderId: web.id, name: "next", severity: "critical", fix: "14.2.25" }),
      makePackage({ folderId: docs.id, name: "next", severity: "critical", fix: "14.2.25" }),
    ];
    const onOpen = vi.fn();
    const { user } = renderWithBoard(<SharedFixes fixes={sharedFixes(rows)} folders={[web, docs, api]} onOpen={onOpen} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Package", "AW", "DO"]);
    const row = screen.getByRole("row", { name: /next/ });
    expect(within(row).getByRole("rowheader")).toHaveTextContent("14.2.25 fixes 2 projects");
    expect(within(row).getByText("in acme-web")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: /next/ }));
    expect(onOpen).toHaveBeenCalledWith(rows[0].key);
  });

  it("says so when no package is shared", () => {
    renderWithBoard(<SharedFixes fixes={[]} folders={[web]} onOpen={vi.fn()} />);
    expect(screen.getByText("No vulnerable package is in more than one project.")).toBeInTheDocument();
  });
});
