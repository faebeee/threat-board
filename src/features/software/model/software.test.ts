import { describe, expect, it } from "vitest";
import type { CatalogProduct } from "@/shared/api";
import { makeSoftware } from "@/test/fixtures";
import { describeCoverage, describeStatus, needingAttention, searchCatalog, suggestionsFor, unconnected } from "./software";

const item = (id: string, name: string, names: string[] = []): CatalogProduct => ({ id, name, kind: "app", names });
const catalog = [
  item("docker", "Docker Engine", ["Docker", "dockerd"]),
  item("docker-desktop", "Docker Desktop"),
  item("1password", "1Password", ["AgileBits"]),
];

describe("searchCatalog", () => {
  it("finds by name and alias, best match first, without tracked ones", () => {
    expect(searchCatalog(catalog, "docker", new Set()).map((c) => c.id)).toEqual(["docker", "docker-desktop"]);
    expect(searchCatalog(catalog, " agile", new Set()).map((c) => c.id)).toEqual(["1password"]);
    expect(searchCatalog(catalog, "desk", new Set()).map((c) => c.id)).toEqual(["docker-desktop"]);
    expect(searchCatalog(catalog, "docker", new Set(["docker"])).map((c) => c.id)).toEqual(["docker-desktop"]);
    expect(searchCatalog(catalog, "  ", new Set())).toEqual([]);
    expect(searchCatalog(catalog, "d", new Set(), 1)).toHaveLength(1);
  });
});

describe("suggestionsFor", () => {
  it("puts what the project's files use first, and leaves out what only others use", () => {
    const s = (id: string, place: string, projects: string[]) => ({ id, name: id, kind: "app" as const, version: "", place, projects });
    const all = [s("a", "/Applications/A.app", []), s("b", "", ["shop"]), s("c", "", ["docs"])];
    expect(suggestionsFor(all, "shop").map((x) => x.id)).toEqual(["b", "a"]);
  });
});

describe("unconnected", () => {
  it("finds software without a project", () => {
    expect(unconnected([makeSoftware(), makeSoftware({ id: "zoom", folderId: "" })]).map((p) => p.id)).toEqual(["zoom"]);
  });
});

describe("describeCoverage", () => {
  it("lists what is watched", () => {
    expect(describeCoverage(["news", "cisa", "feed"])).toBe("news, CISA and vendor feed");
    expect(describeCoverage(["news"])).toBe("news");
    expect(describeCoverage([])).toBe("");
  });
});

describe("describeStatus", () => {
  it("says the most urgent thing first", () => {
    expect(describeStatus(makeSoftware({ vulnerabilities: 2, support: "Support for 8 ended" }))).toEqual({
      text: "2 known vulnerabilities in 8.10.30",
      tone: "bad",
    });
    expect(describeStatus(makeSoftware({ support: "Support for 8 ended", latest: "9" })).tone).toBe("warn");
    expect(describeStatus(makeSoftware({ latest: "8.10.36" })).text).toBe("8.10.36 is available");
    expect(describeStatus(makeSoftware({ error: "HTTP 503" })).text).toBe("HTTP 503");
    expect(describeStatus(makeSoftware({ version: "" })).text).toBe("Set a version to check it for vulnerabilities");
    expect(describeStatus(makeSoftware())).toEqual({ text: "No known vulnerability in 8.10.30", tone: "ok" });
    expect(describeStatus(makeSoftware({ checked: 0 })).text).toBe("Watching news, vendor feed and NVD");
  });
});

describe("needingAttention", () => {
  it("keeps vulnerable, unsupported and outdated software, most urgent first", () => {
    const list = [
      makeSoftware({ id: "a", name: "A", latest: "2" }),
      makeSoftware({ id: "b", name: "B" }),
      makeSoftware({ id: "c", name: "C", vulnerabilities: 1 }),
      makeSoftware({ id: "d", name: "D", support: "Support for 1 ended" }),
    ];
    expect(needingAttention(list).map((p) => p.id)).toEqual(["c", "d", "a"]);
  });
});
