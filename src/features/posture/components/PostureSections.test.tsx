import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makePosture, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { PostureSections } from "./PostureSections";

const exposure = () => screen.getByRole("region", { name: "Exposure of shop" });
const supply = () => screen.getByRole("region", { name: "Supply chain of shop" });
const coverage = () => screen.getByRole("region", { name: "Coverage of shop" });

describe("PostureSections", () => {
  it("shows how long findings are open against their target, and the chance of exploitation", () => {
    renderWithBoard(<PostureSections posture={makePosture()} scope="shop" />);
    expect(exposure()).toHaveTextContent("12%chance that one of 1 open finding is exploited in the next 30 days (EPSS) · most likely lodash 4.17.20 at 12%");
    const targets = within(exposure()).getByRole("list", { name: "Open findings against their target" });
    expect(
      within(targets)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Act now within 7 days1 of 1 past targetoldest lodash 4.17.20, open 10 days",
      "In your code within 30 daysnone open",
      "Indirect within 90 daysnone open",
    ]);
    expect(exposure()).toHaveTextContent("Nothing installed is on CISA's list of exploited vulnerabilities.");
    expect(exposure()).toHaveTextContent("No fix recorded yet.");
  });

  it("names exploited findings with how long they have been exposed, and the time to fix", () => {
    const posture = makePosture({
      exposure: {
        exploited: [{ key: "k", folderId: "f", name: "next 14.1.0", since: NOW - 21 * 86_400 }],
        fixed: [{ tier: "act", fixed: 3, medianDays: 4.2, onTime: 2 }],
        scored: 0,
        top: null,
      },
    });
    renderWithBoard(<PostureSections posture={posture} scope="shop" />);
    expect(within(exposure()).getByRole("list", { name: "Installed while exploited" })).toHaveTextContent("next 14.1.021 days exposed");
    expect(within(exposure()).getByRole("list", { name: "Time to fix" })).toHaveTextContent("Act nowmedian 4 days3 fixes, 2 on time");
    expect(exposure()).toHaveTextContent("No open finding has an EPSS score");
  });

  it("shows the supply chain: size, install scripts, publishers, provenance and how far behind it is", () => {
    renderWithBoard(<PostureSections posture={makePosture()} scope="shop" />);
    expect(supply()).toHaveTextContent("120installed packages · 20 direct, 100 pulled in by others, 30 for development only · npm");
    const items = within(supply()).getByRole("list", { name: "Supply chain" });
    expect(items).toHaveTextContent("Run code when installed2 packages");
    expect(items).toHaveTextContent("Can publish your direct npm dependencies14 accounts");
    expect(items).toHaveTextContent("Rest on a single account40%4 dependencies");
    expect(items).toHaveTextContent("Published with provenance30%");
    expect(items).toHaveTextContent("Behind the latest releases6.5 years9 of 18 direct dependencies behind, added up");
    expect(within(supply()).getByRole("list", { name: "Furthest behind" })).toHaveTextContent("express 4.17.1 → 5.1.02.4 years");
  });

  it("says when publishers and release dates are not known yet", () => {
    renderWithBoard(<PostureSections posture={makePosture({ surface: { npmKnown: 0, dated: 0, lagging: [] } })} scope="shop" />);
    expect(supply()).toHaveTextContent("Who publishes your npm dependencies is not known yet.");
    expect(supply()).toHaveTextContent("Release dates of the direct dependencies are not known yet.");
  });

  it("shows what the checks saw and what they do not look at", () => {
    const posture = makePosture({ coverage: { packages: 4, checked: 3, unreadable: [["yarn.lock", "unsupported version"]], failed: [] } });
    renderWithBoard(<PostureSections posture={posture} scope="shop" />);
    expect(coverage()).toHaveTextContent("75%of 4 installed packages checked against the vulnerability databases");
    expect(within(coverage()).getByRole("list", { name: "Could not be read" })).toHaveTextContent("yarn.lock: unsupported version");
    expect(coverage()).toHaveTextContent("Secrets are looked for in the files as they are now, not in the git history.");
  });
});
