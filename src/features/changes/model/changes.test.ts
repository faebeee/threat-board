import { describe, expect, it } from "vitest";
import type { Change } from "@/shared/api";
import { makeChanges } from "@/test/fixtures";
import { changeCount, changesFor, describeChanges } from "./changes";

const change = (folderId: string, key = folderId): Change => ({ key, risk: false, folderId, title: key, detail: "", rank: 1 });

describe("changes", () => {
  const changes = makeChanges({ since: 100, new: [change("a"), change("b")], worse: [change("a", "a2")], resolved: [change("b", "b2")] });

  it("narrows to one project", () => {
    const own = changesFor(changes, "a");
    expect(own).toEqual({ since: 100, new: [change("a")], worse: [change("a", "a2")], resolved: [] });
    expect(changesFor(changes, null)).toEqual(changes);
  });

  it("counts and describes them", () => {
    expect(changeCount(changes)).toBe(4);
    expect(describeChanges(changes)).toBe("2 new, 1 more urgent, 1 resolved");
    expect(describeChanges(makeChanges({ resolved: [change("a")] }))).toBe("1 resolved");
    expect(describeChanges(makeChanges())).toBe("");
  });
});
