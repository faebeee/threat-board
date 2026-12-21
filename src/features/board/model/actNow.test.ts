import { describe, expect, it } from "vitest";
import { makePackage } from "@/test/fixtures";
import { actNow, mapCallouts, urgency } from "./actNow";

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

  it("picks up to two different urgent packages for the globe's callouts", () => {
    const rows = [
      makePackage({ key: "a1", name: "next", folderId: "a", tier: "act", severity: "critical" }),
      makePackage({ key: "b1", name: "next", folderId: "b", tier: "act", severity: "critical" }),
      makePackage({ key: "q", name: "qs", severity: "moderate" }),
      makePackage({ key: "l", name: "lodash", severity: "critical" }),
      makePackage({ key: "x", name: "axios", severity: "critical" }),
    ];
    expect(mapCallouts(rows).map((r) => r.key)).toEqual(["a1", "l"]);
    expect(mapCallouts([rows[2]])).toEqual([]);
  });
});
