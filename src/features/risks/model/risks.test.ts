import { describe, expect, it } from "vitest";
import { makeRisk } from "@/test/fixtures";
import { describePlaces, filterRisks, openRisks, riskDismissKey, visibleKinds } from "./risks";

describe("risks", () => {
  const secret = makeRisk({ key: "s", kind: "secret", title: "Stripe key", places: [{ path: ".env", line: 1 }] });
  const script = makeRisk({ key: "n", kind: "script", severity: "note", title: "esbuild runs a script" });
  const gone = makeRisk({ key: "d", kind: "action", title: "Unpinned action", dismissed: "Accepted risk" });
  const all = [secret, script, gone];

  it("offers tabs for unusual kinds only when there is something of that kind", () => {
    expect(visibleKinds(all).map((k) => k.id)).toEqual(["secret", "code", "action", "pipeline", "infra", "release", "eol", "script"]);
    const mcp = makeRisk({ kind: "mcp", dismissed: "Accepted risk" });
    expect(visibleKinds([mcp]).map((k) => k.id)).toContain("mcp");
    expect(visibleKinds([makeRisk({ kind: "maintainer" })]).map((k) => k.id)).toContain("maintainer");
  });

  it("counts open risks without install scripts", () => {
    expect(openRisks(all)).toEqual([secret]);
  });

  it("filters by kind, dismissal and search", () => {
    expect(filterRisks(all, "all", "")).toEqual([secret]);
    expect(filterRisks(all, "script", "")).toEqual([script]);
    expect(filterRisks(all, "dismissed", "")).toEqual([gone]);
    expect(filterRisks(all, "all", ".ENV")).toEqual([secret]);
    expect(filterRisks(all, "all", "nothing")).toEqual([]);
  });

  it("describes where a risk was found", () => {
    expect(describePlaces([])).toBe("");
    expect(describePlaces([{ path: "Dockerfile", line: 0 }])).toBe("Dockerfile");
    expect(
      describePlaces([
        { path: ".env", line: 2 },
        { path: "a", line: 0 },
        { path: "b", line: 0 },
      ]),
    ).toBe(".env:2 +2");
  });

  it("dismisses through the folder's risk row", () => {
    expect(riskDismissKey(secret)).toBe("/work/shop|risk");
  });
});
