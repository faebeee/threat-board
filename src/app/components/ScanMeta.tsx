import type { Folder } from "@/shared/api";
import { sumOf } from "@/shared/lib/folders";
import { ago, plural } from "@/shared/lib/format";

/** "Scanned 3 minutes ago · 133 dependencies · 4 lockfiles" for the projects in view. */
export function ScanMeta({ folders }: { folders: Folder[] }) {
  const last = Math.max(...folders.map((f) => f.lastScan), 0);
  return (
    <span className="scan-meta clip" data-tauri-drag-region>
      Scanned {ago(last)} ·{" "}
      {plural(
        sumOf(folders, (f) => f.packageCount),
        "dependency",
        "dependencies",
      )}{" "}
      ·{" "}
      {plural(
        sumOf(folders, (f) => f.lockfiles.length),
        "lockfile",
      )}
    </span>
  );
}
