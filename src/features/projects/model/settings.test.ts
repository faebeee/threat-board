import { describe, expect, it } from "vitest";
import { makeFolder, makeSettings } from "@/test/fixtures";
import { checkGap, choiceOf, projectInput, withCheck } from "./settings";

const folder = makeFolder();

describe("project settings", () => {
  it("changes one thing and keeps the rest", () => {
    expect(projectInput(folder, { importance: "low" })).toEqual({ name: "shop", importance: "low", checks: folder.checks });
  });

  it("turns a check on or off, or back to the general setting", () => {
    const off = withCheck(folder.checks, "codeScan", "off");
    expect(off).toEqual({ ...folder.checks, codeScan: false });
    expect(choiceOf(off.codeScan)).toBe("off");
    expect(choiceOf(withCheck(off, "codeScan", "on").codeScan)).toBe("on");
    expect(choiceOf(withCheck(off, "codeScan", "general").codeScan)).toBe("general");
  });

  it("says why a check that is on finds nothing", () => {
    const remote = makeFolder({ remote: { repo: "acme/shop", branch: "main", private: false, head: "", fetched: 0 } });
    const settings = makeSettings({ secretHistory: true, repoSettings: false });
    expect(checkGap("secretHistory", folder, settings, false)).toBe("");
    expect(checkGap("secretHistory", remote, settings, false)).toMatch(/history is not searched/);
    expect(checkGap("repoSettings", folder, settings, false)).toBe("");
    const on = makeFolder({ checks: { ...folder.checks, repoSettings: true } });
    expect(checkGap("repoSettings", on, settings, false)).toMatch(/sign in under Settings, GitHub/);
    expect(checkGap("repoSettings", on, settings, true)).toBe("");
  });
});
