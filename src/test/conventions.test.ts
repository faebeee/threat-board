/**
 * Checks the project conventions from AGENTS.md that a linter can't see.
 * A failure names the file and the rule, so the fix is obvious.
 */
import { describe, expect, it } from "vitest";

/** Source modules, without tests, test helpers, barrels and the entry point. */
const modules = import.meta.glob<Record<string, unknown>>(
  ["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}", "!/src/test/**", "!/src/**/index.ts", "!/src/main.tsx", "!/src/vite-env.d.ts"],
  { eager: true },
);
const tests = new Set(Object.keys(import.meta.glob("/src/**/*.test.{ts,tsx}")));
const testOf = (path: string) => path.replace(/\.(tsx?)$/, ".test.$1");

describe("conventions", () => {
  it("every module that exports a function has a test file next to it", () => {
    // Components, hooks and logic are functions; modules of only types and constants need no test of their own.
    const untested = Object.entries(modules)
      .filter(([, exports]) => Object.values(exports).some((value) => typeof value === "function"))
      .map(([path]) => path)
      .filter((path) => !tests.has(testOf(path)));
    expect(untested, "Add a colocated test for each of these").toEqual([]);
  });

  it("every feature has a public index", () => {
    const features = new Set(Object.keys(modules).flatMap((path) => /^\/src\/features\/([^/]+)\//.exec(path)?.[1] ?? []));
    const indexes = new Set(Object.keys(import.meta.glob("/src/features/*/index.ts")));
    const missing = [...features].filter((name) => !indexes.has(`/src/features/${name}/index.ts`));
    expect(missing, "Add src/features/<name>/index.ts that exports what other slices may use").toEqual([]);
  });

  it("feature slices do not depend on each other in a cycle", () => {
    const sources = import.meta.glob<string>(["/src/features/**/*.{ts,tsx}", "!/src/features/**/*.test.{ts,tsx}"], {
      eager: true,
      query: "?raw",
      import: "default",
    });
    const uses = new Map<string, Set<string>>();
    for (const [path, text] of Object.entries(sources)) {
      const slice = /^\/src\/features\/([^/]+)\//.exec(path)?.[1] ?? "";
      const used = uses.get(slice) ?? new Set<string>();
      for (const [, other] of text.matchAll(/from "@\/features\/([^/"]+)"/g)) if (other !== slice) used.add(other);
      uses.set(slice, used);
    }
    const cycles: string[] = [];
    const visit = (slice: string, path: string[]) => {
      if (path.includes(slice)) return void cycles.push([...path.slice(path.indexOf(slice)), slice].join(" → "));
      for (const next of uses.get(slice) ?? []) visit(next, [...path, slice]);
    };
    for (const slice of uses.keys()) visit(slice, []);
    expect([...new Set(cycles)], "Move what both slices need into @/shared").toEqual([]);
  });

  it("component files are named after their component", () => {
    const misnamed = Object.entries(modules)
      .filter(([path]) => path.endsWith(".tsx"))
      .filter(([path, exports]) => {
        const name = /([^/]+)\.tsx$/.exec(path)?.[1] ?? "";
        return !(name in exports);
      })
      .map(([path]) => path);
    expect(misnamed, "Export a component with the same name as its .tsx file").toEqual([]);
  });
});
