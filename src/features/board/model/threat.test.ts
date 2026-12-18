import { describe, expect, it } from "vitest";
import { makePackage, makeRisk } from "@/test/fixtures";
import type { IntelItem } from "@/features/intel";
import { threatLevel } from "./threat";

describe("threatLevel", () => {
  it("is severe when something exploited or malicious is used directly", () => {
    expect(threatLevel([makePackage({ tier: "act", exploited: true })], [])).toMatchObject({
      level: "severe",
      why: "lodash: exploited in attacks, used directly",
    });
    expect(threatLevel([makePackage({ tier: "act", malware: true, fix: null })], []).why).toBe("lodash: malicious package, used directly");
    expect(threatLevel([makePackage({ tier: "act", malware: true, ecosystem: "GitHub Actions" })], []).why).toBe(
      "lodash: compromised by attackers, used directly",
    );
  });

  it("is elevated for action items, urgent reports and serious risks", () => {
    expect(threatLevel([makePackage({ tier: "act" }), makePackage({ name: "b", tier: "act" })], []).why).toBe("2 packages need action");
    expect(threatLevel([], [{ band: "act", title: "Big breach" } as IntelItem]).why).toBe("New report: Big breach");
    expect(threatLevel([], [], [makeRisk()]).why).toBe("Stripe live key in .env");
    expect(threatLevel([makePackage({ severity: "critical" })], []).why).toBe("lodash: critical vulnerability");
  });

  it("is guarded for lower risks, and clear without findings", () => {
    expect(threatLevel([makePackage({ severity: "low" })], [])).toMatchObject({ level: "guarded", why: "1 lower-risk finding open" });
    expect(threatLevel([], [], [makeRisk({ severity: "moderate" })]).why).toBe("1 other risk to look at");
    expect(threatLevel([makePackage({ tier: "dismissed" })], [], [makeRisk({ dismissed: "Reviewed" })])).toEqual({
      level: "clear",
      label: "CLEAR",
      why: "No open findings",
    });
  });
});
