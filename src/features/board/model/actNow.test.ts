import { describe, expect, it } from "vitest";
import { makePackage } from "@/test/fixtures";
import { actNow, urgency } from "./actNow";

describe("actNow", () => {
  it("lists open findings by urgency and keeps only a few", () => {
    const rows = [
      makePackage({ name: "low", severity: "low" }),
      makePackage({ name: "act", tier: "act", severity: "high" }),
      makePackage({ name: "gone", tier: "dismissed", severity: "critical" }),
      makePackage({ name: "crit", severity: "critical" }),
      makePackage({ name: "kev", severity: "high", exploited: true }),
    ];
    expect(actNow(rows).map((r) => r.name)).toEqual(["act", "kev", "crit"]);
    expect(actNow(rows, 10)).toHaveLength(4);
  });

  it("puts direct use before indirect at the same severity", () => {
    expect(urgency(makePackage({ direct: true }))).toBeLessThan(urgency(makePackage({ direct: false })));
  });
});
