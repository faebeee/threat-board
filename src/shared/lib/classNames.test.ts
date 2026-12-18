import { expect, it } from "vitest";
import { cx } from "./classNames";

it("cx keeps only the class names that are set", () => {
  expect(cx("panel", false, undefined, "sub-head", null, "")).toBe("panel sub-head");
  expect(cx()).toBe("");
});
