import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeFinding, makePackage } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { buildRings } from "../model/rings";
import { ChainFindings } from "./ChainFindings";

const micromatch = makePackage({
  name: "micromatch",
  severity: "moderate",
  direct: false,
  fix: "4.0.8",
  installs: [{ version: "4.0.5", lockfile: "package-lock.json" }],
});
const findings = buildRings({
  installed: [{ ecosystem: "npm", name: "micromatch", version: "4.0.5", direct: false, dev: false, imported: false, via: ["tailwindcss", "fast-glob"] }],
  rows: [micromatch],
  lit: () => true,
}).findings;

describe("ChainFindings", () => {
  it("shows each finding's versions and the chain that pulls it in, and opens it", async () => {
    const onOpen = vi.fn();
    const { user } = renderWithBoard(<ChainFindings project="acme-web" findings={findings} newKeys={new Set([micromatch.key])} onOpen={onOpen} />);
    const card = screen.getByRole("button", { name: /^MED/ });
    expect(card).toHaveTextContent("4.0.5 → 4.0.8");
    expect(card).toHaveTextContent("New");
    expect(card).toHaveTextContent("Path: acme-webtailwindcssfast-globmicromatch");
    await user.click(card);
    expect(onOpen).toHaveBeenCalledWith(micromatch.key);
  });

  it("shows the highest score and copies the fix of a direct dependency", async () => {
    const next = makePackage({
      name: "next",
      severity: "critical",
      fix: "14.2.25",
      installs: [{ version: "14.1.0", lockfile: "package-lock.json" }],
      advisories: [makeFinding({ score: 7.5 }), makeFinding({ id: "GHSA-f82v-jwr5-mffw", score: 9.1 })],
    });
    const rows = buildRings({
      installed: [{ ecosystem: "npm", name: "next", version: "14.1.0", direct: true, dev: false, imported: true, via: [] }],
      rows: [next],
      lit: () => true,
    }).findings;
    const { user } = renderWithBoard(<ChainFindings project="acme-web" findings={rows} newKeys={new Set()} onOpen={vi.fn()} />);
    expect(screen.getByRole("button", { name: /^CRIT/ })).toHaveTextContent("CRIT9.1");
    await user.click(screen.getByRole("button", { name: "Copy fix for next" }));
    await expect(navigator.clipboard.readText()).resolves.toBe("npm install next@14.2.25");
  });

  it("offers no command for a package another one pulls in", () => {
    renderWithBoard(<ChainFindings project="acme-web" findings={findings} newKeys={new Set()} onOpen={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Copy fix/ })).not.toBeInTheDocument();
  });

  it("says so when nothing is vulnerable", () => {
    renderWithBoard(<ChainFindings project="acme-web" findings={[]} newKeys={new Set()} onOpen={vi.fn()} />);
    expect(screen.getByText("No open findings")).toBeInTheDocument();
  });
});
