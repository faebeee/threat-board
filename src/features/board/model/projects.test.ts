import { describe, expect, it } from "vitest";
import { makeFinding, makeFolder, makePackage } from "@/test/fixtures";
import { arrange, severityBar, sharedFixes, summarize, topScore, weekChange } from "./projects";

const web = makeFolder({ id: "/w/web", name: "web", packageCount: 900, lastScan: 100 });
const docs = makeFolder({ id: "/w/docs", name: "docs", packageCount: 200, lastScan: 300 });
const api = makeFolder({ id: "/w/api", name: "api", packageCount: 500, lastScan: 200 });
const next = (folderId: string, fix: string, o = {}) => makePackage({ folderId, name: "next", severity: "critical", fix, ...o });

describe("summarize", () => {
  it("counts each project's open findings and picks the most urgent as its next step", () => {
    const rows = [
      makePackage({ folderId: web.id, name: "qs", severity: "moderate" }),
      next(web.id, "14.2.25", { tier: "act", advisories: [makeFinding({ score: 9.1 }), makeFinding({ score: 5 })] }),
      next(docs.id, "14.2.25"),
      makePackage({ folderId: web.id, name: "old", tier: "dismissed" }),
    ];
    const [w, d, a] = summarize([web, docs, api], rows, new Set([rows[0].key]), [{ folderId: web.id, counts: [1, 2] }]);
    expect(w.counts).toMatchObject({ critical: 1, moderate: 1, high: 0 });
    expect(w.open).toHaveLength(2);
    expect(w.next?.name).toBe("next");
    expect(w.score).toBe(9.1);
    expect(w.worst).toBe("critical");
    expect(w.fresh).toBe(1);
    expect(w.alsoFixes).toEqual(["docs"]);
    expect(w.trend).toEqual([1, 2]);
    expect(w.act).toBe(true);
    expect(d.alsoFixes).toEqual(["web"]);
    expect(d.trend).toBeNull();
    expect(a).toMatchObject({ worst: null, next: undefined, score: null, act: false });
  });

  it("has no trend before the counts are loaded", () => {
    expect(summarize([web], [], new Set(), null)[0].trend).toBeNull();
  });
});

describe("arrange", () => {
  const list = summarize([web, docs, api], [next(docs.id, "1", { tier: "act" }), makePackage({ folderId: web.id, severity: "low" })], new Set(), null);
  const names = (l: typeof list) => l.map((p) => p.folder.name);

  it("puts the most at risk first, and projects with nothing open last", () => {
    expect(names(arrange(list, "all", "risk"))).toEqual(["docs", "web", "api"]);
  });

  it("puts the project that matters most first among those in the same state", () => {
    const rows = [next(docs.id, "1"), makePackage({ folderId: web.id, severity: "low" })];
    const vital = { ...web, importance: "critical" as const };
    const minor = { ...docs, importance: "low" as const };
    expect(names(arrange(summarize([docs, web, api], rows, new Set(), null), "all", "risk"))).toEqual(["docs", "web", "api"]);
    expect(names(arrange(summarize([minor, vital, api], rows, new Set(), null), "all", "risk"))).toEqual(["web", "docs", "api"]);
    const act = [next(docs.id, "1", { tier: "act" }), rows[1]];
    expect(names(arrange(summarize([minor, vital, api], act, new Set(), null), "all", "risk"))).toEqual(["docs", "web", "api"]);
  });

  it("sorts by name, package count or last check", () => {
    expect(names(arrange(list, "all", "name"))).toEqual(["api", "docs", "web"]);
    expect(names(arrange(list, "all", "packages"))).toEqual(["web", "api", "docs"]);
    expect(names(arrange(list, "all", "checked"))).toEqual(["docs", "api", "web"]);
  });

  it("keeps the projects that need action now, or the ones with nothing open", () => {
    expect(names(arrange(list, "act", "risk"))).toEqual(["docs"]);
    expect(names(arrange(list, "clear", "risk"))).toEqual(["api"]);
  });
});

describe("sharedFixes", () => {
  it("finds packages open in several projects, with the version that fixes all of them", () => {
    const rows = [
      next(web.id, "14.2.3"),
      next(docs.id, "14.10.1", { tier: "act" }),
      makePackage({ folderId: web.id, name: "axios", severity: "high", fix: "1.8.2" }),
      makePackage({ folderId: api.id, name: "axios", severity: "high", fix: null }),
      makePackage({ folderId: web.id, name: "solo" }),
      makePackage({ folderId: docs.id, name: "solo", tier: "dismissed" }),
    ];
    expect(sharedFixes(rows)).toEqual([
      expect.objectContaining({ name: "next", fix: "14.10.1", folderIds: [docs.id, web.id], act: true, severity: "critical" }),
      expect.objectContaining({ name: "axios", fix: null, folderIds: [web.id, api.id], act: false }),
    ]);
  });

  it("counts the same package twice in one project once", () => {
    expect(sharedFixes([next(web.id, "1"), makePackage({ folderId: web.id, name: "next", ecosystem: "npm", key: "other" })])).toEqual([]);
  });
});

describe("topScore", () => {
  it("is the highest advisory score, or null", () => {
    expect(topScore(makePackage({ advisories: [makeFinding({ score: 4 }), makeFinding({ score: null })] }))).toBe(4);
    expect(topScore(makePackage({ advisories: [makeFinding({ score: null })] }))).toBeNull();
  });
});

describe("weekChange", () => {
  it("compares the last count with the one a week before", () => {
    expect(weekChange([1, 1, 1, 1, 1, 1, 2, 3, 3, 3, 3, 3, 3, 4])).toEqual({ text: "+2 this week", tone: "up" });
    expect(weekChange([5, 4])).toEqual({ text: "−1 this week", tone: "down" });
    expect(weekChange([2, 2])).toEqual({ text: "no change this week", tone: "flat" });
  });
});

describe("severityBar", () => {
  it("splits 100 by severity, worst first", () => {
    expect(severityBar({ critical: 1, high: 0, moderate: 3, low: 0, unknown: 2 })).toEqual([
      { level: "critical", x: 0, width: 24 },
      { level: "moderate", x: 25, width: 74 },
    ]);
    expect(severityBar({ critical: 0, high: 0, moderate: 0, low: 0, unknown: 0 })).toEqual([]);
  });
});
