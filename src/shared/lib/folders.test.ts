import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFolder, NOW } from "@/test/fixtures";
import { coverageGaps, describeFolder, folderName, homeRelative, sumOf } from "./folders";

describe("folders", () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  const gappy = makeFolder({
    uncovered: ["pom.xml"],
    lockfiles: [{ path: "yarn.lock", ecosystem: "npm", packageCount: 3, warning: "Yarn 1 lockfile without versions" }],
  });

  it("finds names, gaps and totals", () => {
    expect(folderName([makeFolder()], "/work/shop")).toBe("shop");
    expect(folderName([], "gone")).toBe("");
    expect(coverageGaps(gappy)).toBe(2);
    expect(sumOf([makeFolder(), makeFolder()], (f) => f.packageCount)).toBe(240);
    expect(homeRelative("/Users/me/work/shop")).toBe("~/work/shop");
  });

  it("describes a project", () => {
    expect(describeFolder(makeFolder())).toBe("1 lockfile · 120 packages · scanned 5 minutes ago");
    expect(describeFolder(gappy)).toBe("1 lockfile · 120 packages · scanned 5 minutes ago · 2 gaps in coverage");
    expect(describeFolder(makeFolder({ error: "Folder not found" }))).toBe("Folder not found");
  });
});
