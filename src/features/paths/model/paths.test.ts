import { describe, expect, it } from "vitest";
import { makeAttackPath } from "@/test/fixtures";
import { pathsInto } from "./paths";

describe("pathsInto", () => {
  it("keeps the order and narrows to one project", () => {
    const [a, b] = [makeAttackPath(), makeAttackPath({ id: "b", folderId: "/work/docs" })];
    expect(pathsInto([a, b], null)).toEqual([a, b]);
    expect(pathsInto([a, b], "/work/docs")).toEqual([b]);
  });
});
