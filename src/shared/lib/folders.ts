import type { Folder, HistoryInfo } from "@/shared/api";
import { ago, day, plural } from "./format";

/** The folder id the backend gives findings about this computer rather than a project. */
export const MACHINE_ID = "this-computer";

/** The folder id the backend gives findings about tracked software that is not connected to a project. */
export const SOFTWARE_ID = "your-software";

/** The display name of a monitored folder, this computer or your software, or an empty string if it is gone. */
export const folderName = (folders: Folder[], id: string): string =>
  id === MACHINE_ID ? "This computer" : id === SOFTWARE_ID ? "Your software" : (folders.find((f) => f.id === id)?.name ?? "");

/** "shop, api": the names of several projects, in the order they are listed in. */
export const projectNames = (folders: Folder[], ids: string[]): string =>
  folders
    .filter((f) => ids.includes(f.id))
    .map((f) => f.name)
    .join(", ");

/** Lockfiles that could not be read fully, plus manifests without a supported lockfile. */
export const coverageGaps = (folder: Folder): number => folder.lockfiles.filter((l) => l.warning).length + folder.uncovered.length;

/** Shortens the home directory to "~" for display. */
export const homeRelative = (path: string): string => path.replace(/^\/Users\/[^/]+/, "~");

/** Where a project lives, for display: its folder, or its repository and branch on GitHub. */
export const folderLocation = (f: Folder): string => (f.remote ? `github.com/${f.remote.repo} · ${f.remote.branch}` : homeRelative(f.path));

/** The repository's page on GitHub. */
export const repoUrl = (repo: string): string => `https://github.com/${repo}`;

/** Sums a number over the given folders. */
export const sumOf = (folders: Folder[], value: (f: Folder) => number): number => folders.reduce((n, f) => n + value(f), 0);

/** One line about a project's last scan, or its error. */
export function describeFolder(f: Folder): string {
  if (f.error) return f.error;
  const gaps = coverageGaps(f);
  return `${plural(f.lockfiles.length, "lockfile")} · ${plural(f.packageCount, "package")} · scanned ${ago(f.lastScan)}${gaps ? ` · ${plural(gaps, "gap")} in coverage` : ""}`;
}

/** How far back the lockfile history of a project goes, or why there is none. Empty before it was read. */
export function describeHistory(h: HistoryInfo | undefined): string {
  if (!h) return "";
  if (h.error) return h.error;
  if (h.commits === 0) return "No lockfile changes in the git history";
  return `${plural(h.commits, "lockfile change")} in the git history since ${day(h.since)}`;
}
