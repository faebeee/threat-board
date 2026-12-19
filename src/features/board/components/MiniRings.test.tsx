import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makePackage } from "@/test/fixtures";
import { buildRings } from "../model/rings";
import { MiniRings } from "./MiniRings";

describe("MiniRings", () => {
  it("draws each package and each finding with its chain, as one named picture", () => {
    const row = makePackage({ name: "micromatch", severity: "moderate", direct: false });
    const layout = buildRings({
      installed: [
        { ecosystem: "npm", name: "tailwindcss", version: "1", direct: true, dev: false, imported: false, via: [] },
        { ecosystem: "npm", name: "lodash", version: "4.17.15", direct: false, dev: false, imported: false, via: ["tailwindcss", "fast-glob"] },
      ],
      rows: [row],
      lit: () => true,
    });
    render(<MiniRings layout={layout} label="Dependency rings of shop: 1 vulnerable package" />);
    const picture = screen.getByRole("img", { name: "Dependency rings of shop: 1 vulnerable package" });
    expect(picture.querySelectorAll(".mini-dot")).toHaveLength(2);
    expect(picture.querySelector(".mini-finding")).toHaveAttribute("data-level", "moderate");
  });
});
