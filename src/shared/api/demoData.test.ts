import { describe, expect, it } from "vitest";
import { NOW } from "@/test/fixtures";
import {
  DEMO_FOLDER_IDS,
  demoAgentPrompt,
  demoBriefing,
  demoBriefings,
  demoExposure,
  demoFixPlan,
  demoInventory,
  demoRepos,
  demoRows,
  demoSnapshot,
  demoSummaryModels,
  demoThreatHistory,
  demoTrends,
} from "./demoData";

describe("demoSnapshot", () => {
  const snapshot = demoSnapshot(NOW);

  it("is the same for the same moment, with every time counted back from it", () => {
    expect(demoSnapshot(NOW)).toEqual(snapshot);
    expect(snapshot.lastCheck).toBeLessThan(NOW);
    expect(snapshot.lastCheck).toBeGreaterThan(NOW - 3600);
    expect(snapshot.folders.every((f) => f.lastScan <= NOW)).toBe(true);
    expect(demoSnapshot(NOW + 86_400).lastCheck).toBe(snapshot.lastCheck + 86_400);
  });

  it("shows the five demo projects, one of them a GitHub repository", () => {
    expect(snapshot.folders.map((f) => f.id)).toEqual([...DEMO_FOLDER_IDS]);
    expect(snapshot.folders.filter((f) => f.remote).map((f) => f.remote?.repo)).toEqual(["acme/insights"]);
  });

  it("has findings in every tier, one exploited in attacks, and a project with none", () => {
    expect(new Set(snapshot.packages.map((p) => p.tier))).toEqual(new Set(["act", "used", "indirect", "dev"]));
    expect(snapshot.packages.filter((p) => p.exploited).map((p) => p.name)).toEqual(["org.apache.logging.log4j:log4j-core"]);
    expect(snapshot.packages.some((p) => p.folderId === "/Users/demo/work/docs-site")).toBe(false);
  });

  it("shows made-up services, one of them with a problem", () => {
    expect(snapshot.services.watched.filter((s) => s.status !== "ok").map((s) => s.name)).toEqual(["Acme Deploy"]);
    expect(snapshot.services.watched.every((s) => s.url.endsWith(".example"))).toBe(true);
  });

  it("only refers to projects, rows, risks and news that exist", () => {
    const folders = new Set(snapshot.folders.map((f) => f.id));
    const rows = new Set(snapshot.packages.map((p) => p.key));
    const risks = new Set(snapshot.risks.map((r) => r.key));
    const news = new Set(snapshot.news.map((n) => n.id));
    expect([...snapshot.packages, ...snapshot.risks, ...snapshot.images].every((x) => folders.has(x.folderId))).toBe(true);
    expect(snapshot.posture.projects.map((p) => p.folderId)).toEqual([...DEMO_FOLDER_IDS]);
    for (const { link } of snapshot.summary?.points ?? []) {
      const [kind, target] = [link.slice(0, link.indexOf(":")), link.slice(link.indexOf(":") + 1)];
      expect({ package: rows, risk: risks, news }[kind]?.has(target), link).toBe(true);
    }
    expect([...snapshot.changes.new, ...snapshot.changes.worse].every((c) => rows.has(c.key) || risks.has(c.key))).toBe(true);
    expect(snapshot.news.every((n) => snapshot.sources.some((s) => s.id === n.sourceId))).toBe(true);
  });

  it("lists every advisory of an open finding once, with all the projects it affects", () => {
    const axios = snapshot.advisories.filter((a) => a.cve === "CVE-2023-45857");
    expect(axios).toHaveLength(1);
    expect(axios[0].folders).toEqual(["/Users/demo/work/storefront", "/Users/demo/work/billing-api"]);
  });
});

describe("demoInventory", () => {
  const inventory = demoInventory();

  it("has every vulnerable package where its row says, in the installed version", () => {
    for (const row of demoRows()) {
      const installed = inventory.find((i) => i.folderId === row.folderId)?.packages.find((p) => p.name === row.name);
      expect(installed, row.key).toMatchObject({ version: row.installs[0].version, direct: row.direct, dev: row.dev });
    }
  });

  it("lists each package of a project once, and counts as many as the project says", () => {
    const folders = demoSnapshot(NOW).folders;
    for (const { folderId, packages } of inventory) {
      expect(new Set(packages.map((p) => p.name)).size, folderId).toBe(packages.length);
      expect(folders.find((f) => f.id === folderId)?.packageCount).toBe(packages.length);
    }
  });

  it("has direct, pulled in, deep and development packages", () => {
    const all = inventory.flatMap((i) => i.packages);
    expect(all.some((p) => p.direct && !p.dev)).toBe(true);
    expect(all.some((p) => p.via.length === 1)).toBe(true);
    expect(all.some((p) => p.via.length >= 2)).toBe(true);
    expect(all.some((p) => p.dev)).toBe(true);
  });
});

describe("demo history", () => {
  it("records each project's levels oldest first, ending before now", () => {
    const history = demoThreatHistory(NOW);
    expect(history.map((h) => h.folderId)).toEqual([...DEMO_FOLDER_IDS]);
    for (const { points } of history) {
      expect(points.map((p) => p.at)).toEqual([...points.map((p) => p.at)].sort((a, b) => a - b));
      expect(points[points.length - 1].at).toBeLessThan(NOW);
    }
  });

  it("has two weeks of counts for every project", () => {
    expect(demoTrends().map((t) => t.counts.length)).toEqual([14, 14, 14, 14, 14]);
  });
});

describe("demo briefings", () => {
  it("lists a week of briefings, newest first, filtered by every word of the query", () => {
    const list = demoBriefings(NOW);
    expect(list).toHaveLength(7);
    expect(list[0].to).toBeGreaterThan(list[1].to);
    expect(demoBriefings(NOW, "LEDGER-service snakeyaml").map((b) => b.headline)).toEqual(["SnakeYAML in ledger-service is more likely to be exploited now."]);
    expect(demoBriefings(NOW, "nothing like this")).toEqual([]);
  });

  it("opens a listed briefing with its sections, and no other", () => {
    const [first] = demoBriefings(NOW);
    expect(demoBriefing(NOW, first.id)?.sections.map((s) => s.kind)).toEqual(["new", "resolved", "open", "news"]);
    expect(demoBriefing(NOW, "1999-01-01")).toBeNull();
  });
});

describe("demo answers", () => {
  it("finds a package in the lockfile history of the projects that install it", () => {
    const answer = demoExposure(NOW, { name: "Lodash", ecosystem: "", versions: "", from: null, to: null });
    expect(answer.hits.map((h) => [h.folderId, h.version])).toContainEqual(["/Users/demo/work/storefront", "4.17.20"]);
    expect(demoExposure(NOW, { name: "left-pad", ecosystem: "", versions: "", from: null, to: null }).hits).toEqual([]);
    expect(demoExposure(NOW, { name: "lodash", ecosystem: "PyPI", versions: "", from: null, to: null }).hits).toEqual([]);
  });

  it("plans a fix with the project's own package manager", () => {
    const rows = demoRows();
    const key = (name: string, folder: string) => rows.find((r) => r.name === name && r.folderId.endsWith(folder))?.key ?? "";
    expect(demoFixPlan(key("lodash", "storefront")).command).toBe("npm install lodash@4.17.21");
    expect(demoFixPlan(key("axios", "billing-api")).command).toBe("pnpm add axios@1.6.0");
    expect(demoFixPlan(key("jinja2", "insights")).tests).toBe("uv run pytest");
    expect(demoFixPlan("nothing").command).toBeNull();
  });

  it("writes an agent prompt with the urgent findings, or all of them", () => {
    const urgent = demoAgentPrompt("/Users/demo/work/storefront", "urgent");
    const all = demoAgentPrompt("/Users/demo/work/storefront", "all");
    expect(urgent.text).toContain("# Fix the open findings in storefront");
    expect(urgent.packages).toBeLessThan(all.packages);
    expect(demoAgentPrompt("/Users/demo/work/docs-site", "all")).toMatchObject({ packages: 0, risks: 0 });
  });

  it("offers summary models and repositories", () => {
    expect(demoSummaryModels().ollamaRunning).toBe(true);
    expect(demoRepos(NOW).map((r) => r.repo)).toContain("acme/insights");
  });
});
