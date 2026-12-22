import { describe, expect, it } from "vitest";
import { makeFolder, makePackage } from "@/test/fixtures";
import { MACHINE_ID } from "@/shared/lib/folders";
import { findingsLine, hash, litBy, mapProjects, seeded, unit, urgencyRank } from "./exposureMap";

describe("exposure map helpers", () => {
  it("hashes text stably", () => {
    expect(hash("lodash")).toBe(hash("lodash"));
    expect(hash("lodash")).not.toBe(hash("lodas"));
  });

  it("gives nearly equal texts unrelated numbers from 0 up to 1", () => {
    const names = Array.from({ length: 400 }, (_, i) => `npm|package-${i}@1.0.0`);
    const a = names.map((n) => unit(`${n}#a`));
    const b = names.map((n) => unit(`${n}#b`));
    expect([...a, ...b].every((x) => x >= 0 && x < 1)).toBe(true);
    // Unrelated numbers are a third apart on average.
    const apart = a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0) / names.length;
    expect(apart).toBeGreaterThan(0.28);
    expect(unit("lodash")).toBe(unit("lodash"));
  });

  it("gives the same numbers for the same seed, between 0 and 1", () => {
    const a = seeded(7);
    const b = seeded(7);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect(first.every((x) => x >= 0 && x < 1)).toBe(true);
  });

  it("summarises findings by severity", () => {
    expect(findingsLine([makePackage({ severity: "critical" }), makePackage({ severity: "moderate" }), makePackage({ severity: "moderate" })])).toBe(
      "1 crit · 2 med",
    );
    expect(findingsLine([])).toBe("no findings");
  });

  it("ranks act-now findings first, then by severity", () => {
    expect(urgencyRank(makePackage({ tier: "act", severity: "low" }))).toBeLessThan(urgencyRank(makePackage({ severity: "critical" })));
    expect(urgencyRank(makePackage({ severity: "critical" }))).toBeLessThan(urgencyRank(makePackage({ severity: "high" })));
  });
});

describe("litBy", () => {
  it("lights every finding, the act-now ones, or the new ones", () => {
    const act = makePackage({ name: "next", tier: "act" });
    const used = makePackage({ name: "cookie" });
    const keep = (filter: "vulnerable" | "act" | "new") => [act, used].filter(litBy(filter, new Set([used.key]))).map((r) => r.name);
    expect(keep("vulnerable")).toEqual(["next", "cookie"]);
    expect(keep("act")).toEqual(["next"]);
    expect(keep("new")).toEqual(["cookie"]);
  });
});

describe("mapProjects", () => {
  const machine = { scanned: 1, tools: 9, extensions: 2, mcpServers: 0, credentials: 0 };

  it("adds this computer after the projects when it has tools", () => {
    const shop = makeFolder();
    expect(mapProjects([shop], machine, true)).toEqual([shop, { id: MACHINE_ID, name: "This computer", packageCount: 9 }]);
  });

  it("leaves it out when it is not checked, not checked yet, or has no tools", () => {
    const folders = [makeFolder()];
    expect(mapProjects(folders, machine, false)).toBe(folders);
    expect(mapProjects(folders, { ...machine, scanned: 0 }, true)).toBe(folders);
    expect(mapProjects(folders, { ...machine, tools: 0 }, true)).toBe(folders);
  });
});
