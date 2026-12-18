import { describe, expect, it } from "vitest";
import type { RepoInfo } from "@/shared/api";
import { makeFolder } from "@/test/fixtures";
import { filterRepos, looksLikeRepo, signInMethod } from "./github";

const repo = (name: string, description = ""): RepoInfo => ({ repo: name, private: false, defaultBranch: "main", description, pushed: "" });

describe("signInMethod", () => {
  it("says how the app signed in", () => {
    expect(signInMethod("gh")).toBe("via the gh tool");
    expect(signInMethod("device")).toBe("via GitHub sign-in");
    expect(signInMethod("token")).toBe("with a token");
    expect(signInMethod(null)).toBe("");
  });
});

describe("filterRepos", () => {
  const repos = [repo("acme/shop", "The web shop"), repo("acme/api"), repo("me/notes")];

  it("searches names and descriptions", () => {
    expect(filterRepos(repos, "SHOP", []).map((r) => r.repo)).toEqual(["acme/shop"]);
    expect(filterRepos(repos, "web", []).map((r) => r.repo)).toEqual(["acme/shop"]);
    expect(filterRepos(repos, " ", [])).toHaveLength(3);
  });

  it("leaves out repositories that are monitored already", () => {
    const monitored = makeFolder({ remote: { repo: "Acme/API", branch: "main", private: false, head: "", fetched: 0 } });
    expect(filterRepos(repos, "acme", [makeFolder(), monitored]).map((r) => r.repo)).toEqual(["acme/shop"]);
  });
});

describe("looksLikeRepo", () => {
  it("accepts owner/name and links", () => {
    for (const input of ["acme/shop", "https://github.com/acme/shop", "github.com/acme/shop.git", "git@github.com:acme/shop.git", " acme/shop/ "]) {
      expect(looksLikeRepo(input), input).toBe(true);
    }
  });

  it("rejects anything else", () => {
    for (const input of ["", "acme", "acme/", "a b/c", "https://gitlab.com/a/b"]) expect(looksLikeRepo(input), input).toBe(false);
  });
});
