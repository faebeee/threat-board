import { describe, expect, it } from "vitest";
import { signInMethod } from "./github";

describe("signInMethod", () => {
  it("says how the app signed in", () => {
    expect(signInMethod("gh")).toBe("via the gh tool");
    expect(signInMethod("device")).toBe("via GitHub sign-in");
    expect(signInMethod("token")).toBe("with a token");
    expect(signInMethod(null)).toBe("");
  });
});
