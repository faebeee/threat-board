import type { GithubAccount } from "@/shared/api";

/** "via the gh tool", for the line that says who is signed in. */
export function signInMethod(method: GithubAccount["method"]): string {
  if (method === "gh") return "via the gh tool";
  if (method === "device") return "via GitHub sign-in";
  if (method === "token") return "with a token";
  return "";
}
