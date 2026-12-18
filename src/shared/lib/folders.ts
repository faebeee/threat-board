import type { Folder } from "@/shared/api";
import { ago, plural } from "./format";

/** The display name of a monitored folder, or an empty string if it is gone. */
export const folderName = (folders: Folder[], id: string): string => folders.find((f) => f.id === id)?.name ?? "";

/** Lockfiles that could not be read fully, plus manifests without a supported lockfile. */
export const coverageGaps = (folder: Folder): number => folder.lockfiles.filter((l) => l.warning).length + folder.uncovered.length;

/** Shortens the home directory to "~" for display. */
export const homeRelative = (path: string): string => path.replace(/^\/Users\/[^/]+/, "~");

/** Sums a number over the given folders. */
export const sumOf = (folders: Folder[], value: (f: Folder) => number): number => folders.reduce((n, f) => n + value(f), 0);

/** One line about a project's last scan, or its error. */
export function describeFolder(f: Folder): string {
  if (f.error) return f.error;
  const gaps = coverageGaps(f);
  return `${plural(f.lockfiles.length, "lockfile")} · ${plural(f.packageCount, "package")} · scanned ${ago(f.lastScan)}${gaps ? ` · ${plural(gaps, "gap")} in coverage` : ""}`;
}
