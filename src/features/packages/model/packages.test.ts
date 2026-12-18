import { describe, expect, it } from "vitest";
import { makeFinding, makePackage } from "@/test/fixtures";
import { MACHINE_ID } from "@/shared/lib/folders";
import { actionTitle, advisoryFacts, countTier, filterPackages, fixCommand, leadAdvisory, mustRemove, reachText, topAction, versionsOf } from "./packages";

describe("mustRemove", () => {
  it("is true for a malicious package", () => {
    expect(mustRemove(makePackage({ malware: true, fix: null }))).toBe(true);
  });

  it("is false for a compromised action that has a clean version", () => {
    expect(mustRemove(makePackage({ malware: true, ecosystem: "GitHub Actions", fix: "46.0.1" }))).toBe(false);
    expect(mustRemove(makePackage({ malware: true, ecosystem: "GitHub Actions", fix: null }))).toBe(true);
  });
});

describe("fixCommand", () => {
  const cmd = (ecosystem: string, lockfile: string, o = {}) =>
    fixCommand(makePackage({ ecosystem, installs: [{ version: "1.0.0", lockfile }], fix: "1.2.3", ...o }));

  it.each([
    ["npm", "package-lock.json", "npm install lodash@1.2.3"],
    ["npm", "pnpm-lock.yaml", "pnpm add lodash@1.2.3"],
    ["npm", "yarn.lock", "yarn add lodash@1.2.3"],
    ["npm", "bun.lock", "bun add lodash@1.2.3"],
    ["npm", "apps/web/pnpm-lock.yaml", "cd apps/web && pnpm add lodash@1.2.3"],
    ["PyPI", "uv.lock", 'uv add "lodash>=1.2.3"'],
    ["PyPI", "poetry.lock", 'poetry add "lodash>=1.2.3"'],
    ["PyPI", "requirements.txt", 'pip install "lodash>=1.2.3"'],
    ["crates.io", "Cargo.lock", "cargo update -p lodash --precise 1.2.3"],
    ["Go", "go.mod", "go get lodash@v1.2.3"],
    ["RubyGems", "Gemfile.lock", "bundle update lodash"],
    ["Packagist", "composer.lock", "composer update lodash"],
  ])("%s with %s", (ecosystem, lockfile, expected) => {
    expect(cmd(ecosystem, lockfile)).toBe(expected);
  });

  it.each([
    ["npm", "/opt/homebrew/lib/node_modules", "npm install -g lodash@1.2.3"],
    ["crates.io", "~/.cargo/bin", "cargo install lodash --version 1.2.3"],
    ["PyPI", "~/.local/pipx/venvs/lodash", "pipx upgrade lodash"],
    ["PyPI", "~/.local/share/uv/tools/lodash", "uv tool upgrade lodash"],
  ])("%s installed on this computer in %s", (ecosystem, lockfile, expected) => {
    expect(cmd(ecosystem, lockfile, { folderId: MACHINE_ID })).toBe(expected);
  });

  it("leaves MCP servers on this computer to their config file", () => {
    expect(cmd("npm", "~/.cursor/mcp.json", { folderId: MACHINE_ID })).toBeNull();
  });

  it("gives nothing to copy without a direct, clean fix", () => {
    expect(cmd("npm", "package-lock.json", { fix: null })).toBeNull();
    expect(cmd("npm", "package-lock.json", { direct: false })).toBeNull();
    expect(cmd("npm", "package-lock.json", { malware: true })).toBeNull();
    expect(cmd("Maven", "gradle.lockfile")).toBeNull();
  });
});

describe("package helpers", () => {
  it("names the action", () => {
    expect(actionTitle(makePackage())).toBe("Update lodash to 4.17.21");
    expect(actionTitle(makePackage({ fix: null }))).toBe("Review lodash");
    expect(actionTitle(makePackage({ malware: true }))).toBe("Remove lodash");
  });

  it("lists each installed version once", () => {
    const row = makePackage({
      installs: [
        { version: "1.0.0", lockfile: "a" },
        { version: "1.0.0", lockfile: "b" },
        { version: "2.0.0", lockfile: "c" },
      ],
    });
    expect(versionsOf(row)).toEqual(["1.0.0", "2.0.0"]);
  });

  it("leads with the first open advisory", () => {
    const dismissed = makeFinding({ id: "A", dismissed: "Accepted risk" });
    const open = makeFinding({ id: "B" });
    expect(leadAdvisory(makePackage({ advisories: [dismissed, open] }))?.id).toBe("B");
    expect(leadAdvisory(makePackage({ advisories: [dismissed] }))?.id).toBe("A");
  });

  it("puts something to act on first, else the first serious finding", () => {
    const low = makePackage({ name: "a", severity: "low" });
    const high = makePackage({ name: "b", severity: "high" });
    const act = makePackage({ name: "c", tier: "act", severity: "moderate" });
    expect(topAction([low, high, act])?.name).toBe("c");
    expect(topAction([low, high])?.name).toBe("b");
    expect(topAction([low])).toBeUndefined();
  });

  it("describes an advisory in one line", () => {
    expect(advisoryFacts(makeFinding({ published: "", epss: 0.004 }))).toBe("High 7.2 · under 1% chance of exploitation within 30 days · fixed in 4.17.21");
    expect(advisoryFacts(makeFinding({ informational: true, epss: null, fix: null, published: "" }))).toBe("Notice");
  });
});

describe("filterPackages", () => {
  const lodash = makePackage({ name: "lodash", tier: "act", severity: "critical" });
  const qs = makePackage({
    name: "qs",
    tier: "indirect",
    severity: "moderate",
    advisories: [makeFinding({ cve: "CVE-2022-24999", summary: "Prototype pollution" })],
  });
  const gone = makePackage({ name: "old", tier: "dismissed" });
  const rows = [lodash, qs, gone];

  it("leaves out dismissed rows unless asked for", () => {
    expect(filterPackages(rows, "all", null, "")).toEqual([lodash, qs]);
    expect(filterPackages(rows, "dismissed", null, "")).toEqual([gone]);
    expect(countTier(rows, "all")).toBe(2);
    expect(countTier(rows, "dismissed")).toBe(1);
  });

  it("filters by tier and severity", () => {
    expect(filterPackages(rows, "indirect", null, "")).toEqual([qs]);
    expect(filterPackages(rows, "all", "critical", "")).toEqual([lodash]);
  });

  it("finds a package by name, CVE or summary", () => {
    expect(filterPackages(rows, "all", null, "LODASH")).toEqual([lodash]);
    expect(filterPackages(rows, "all", null, "cve-2022-24999")).toEqual([qs]);
    expect(filterPackages(rows, "all", null, "pollution")).toEqual([qs]);
  });
});

describe("reachText", () => {
  it("is empty when nothing was searched", () => {
    expect(reachText(null)).toBeNull();
  });

  it("names each called function once", () => {
    const call = (symbol: string, line: number) => ({ path: "a.go", line, symbol });
    expect(reachText({ symbols: ["Serve", "ServeConn"], calls: [call("Serve", 1), call("Serve", 9), call("ServeConn", 4)] })).toBe(
      "Your code calls Serve, ServeConn, which this advisory names as affected:",
    );
  });

  it("lists what was looked for when nothing names it", () => {
    expect(reachText({ symbols: ["insert_many"], calls: [] })).toBe(
      "Your code imports it, but none of its files names the affected functions (insert_many). A call through another package would not show here.",
    );
  });
});
