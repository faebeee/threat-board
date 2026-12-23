import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFolder, NOW } from "@/test/fixtures";
import {
  coverageGaps,
  describeFolder,
  describeHistory,
  folderLocation,
  folderName,
  homeRelative,
  MACHINE_ID,
  projectNames,
  repoUrl,
  SOFTWARE_ID,
  sumOf,
} from "./folders";

describe("folders", () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  const gappy = makeFolder({
    uncovered: ["pom.xml"],
    lockfiles: [{ path: "yarn.lock", ecosystem: "npm", packageCount: 3, warning: "Yarn 1 lockfile without versions" }],
  });

  it("names several projects in one line", () => {
    const folders = [makeFolder({ id: "a", name: "api" }), makeFolder({ id: "b", name: "shop" })];
    expect(projectNames(folders, ["b", "a", "gone"])).toBe("api, shop");
    expect(projectNames(folders, [])).toBe("");
  });

  it("finds names, gaps and totals", () => {
    expect(folderName([makeFolder()], "/work/shop")).toBe("shop");
    expect(folderName([], "gone")).toBe("");
    expect(folderName([], MACHINE_ID)).toBe("This computer");
    expect(folderName([], SOFTWARE_ID)).toBe("Your software");
    expect(coverageGaps(gappy)).toBe(2);
    expect(sumOf([makeFolder(), makeFolder()], (f) => f.packageCount)).toBe(240);
    expect(homeRelative("/Users/me/work/shop")).toBe("~/work/shop");
  });

  it("describes a project", () => {
    expect(describeFolder(makeFolder())).toBe("1 lockfile · 120 packages · scanned 5 minutes ago");
    expect(describeFolder(gappy)).toBe("1 lockfile · 120 packages · scanned 5 minutes ago · 2 gaps in coverage");
    expect(describeFolder(makeFolder({ error: "Folder not found" }))).toBe("Folder not found");
  });

  it("says how far back the lockfile history goes", () => {
    const h = { folderId: "f", built: NOW, commits: 12, since: NOW - 86400, error: null };
    expect(describeHistory(undefined)).toBe("");
    expect(describeHistory(h)).toBe("12 lockfile changes in the git history since Dec 17, 2026");
    expect(describeHistory({ ...h, commits: 0 })).toBe("No lockfile changes in the git history");
    expect(describeHistory({ ...h, error: "Not in a git repository" })).toBe("Not in a git repository");
  });
});

describe("folderLocation", () => {
  it("shows a folder relative to the home folder, and a repository with its branch", () => {
    expect(folderLocation(makeFolder({ path: "/Users/me/work/shop" }))).toBe("~/work/shop");
    const remote = { repo: "acme/shop", branch: "main", private: false, head: "", fetched: 0 };
    expect(folderLocation(makeFolder({ remote }))).toBe("github.com/acme/shop · main");
    expect(repoUrl("acme/shop")).toBe("https://github.com/acme/shop");
  });
});
