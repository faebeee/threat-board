import type { Folder, GithubAccount, RepoInfo } from "@/shared/api";

/** Repositories listed at most, so a large organisation does not flood the dialog. */
export const MAX_LISTED = 50;

/** "via the gh tool", for the line that says who is signed in. */
export function signInMethod(method: GithubAccount["method"]): string {
  if (method === "gh") return "via the gh tool";
  if (method === "device") return "via GitHub sign-in";
  if (method === "token") return "with a token";
  return "";
}

/** Repositories that match the search and are not monitored yet, in GitHub's order (most recently pushed first). */
export function filterRepos(repos: RepoInfo[], query: string, folders: Folder[]): RepoInfo[] {
  const q = query.trim().toLowerCase();
  const monitored = new Set(folders.flatMap((f) => (f.remote ? [f.remote.repo.toLowerCase()] : [])));
  return repos.filter((r) => !monitored.has(r.repo.toLowerCase()) && (!q || r.repo.toLowerCase().includes(q) || r.description.toLowerCase().includes(q)));
}

/** Whether text can name a repository: `owner/name`, or a github.com link. The backend has the final say. */
export function looksLikeRepo(input: string): boolean {
  const t = input
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//, "")
    .replace(/^git@github\.com:/, "")
    .replace(/(\.git)?\/?$/, "");
  return /^[\w.-]+\/[\w.-]+$/.test(t);
}
