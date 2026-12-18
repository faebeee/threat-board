import { useMemo } from "react";
import type { Folder, Severity, Snapshot } from "@/shared/api";
import { changesFor } from "@/features/changes";
import { sumOf } from "@/shared/lib/folders";
import { buildIntel } from "@/features/intel";
import { topAction } from "@/features/packages";
import { threatLevel } from "../model/threat";

/** Everything the board shows, narrowed to one project or to all of them. */
export function useBoardView(snapshot: Snapshot, folder: Folder | null) {
  const intel = useMemo(() => buildIntel(snapshot, folder), [snapshot, folder]);
  return useMemo(() => {
    const own = <T extends { folderId: string }>(list: T[]) => list.filter((x) => !folder || x.folderId === folder.id);
    const packages = own(snapshot.packages);
    const open = packages.filter((p) => p.tier !== "dismissed");
    const risks = own(snapshot.risks);
    const changes = changesFor(snapshot.changes, folder?.id ?? null);
    const folders = folder ? [folder] : snapshot.folders;
    const counts = { critical: 0, high: 0, moderate: 0, low: 0, unknown: 0 } satisfies Record<Severity, number>;
    for (const p of open) counts[p.severity]++;
    return {
      intel,
      /** All package rows in view, dismissed ones included. */
      packages,
      risks,
      images: own(snapshot.images),
      changes,
      /** Keys of findings that are new since the board was last marked as seen. */
      newKeys: new Set(changes.new.map((c) => c.key)),
      threat: threatLevel(packages, intel, risks),
      counts,
      top: topAction(open),
      checked: sumOf(folders, (f) => f.packageCount),
      waiting: sumOf(folders, (f) => f.unchecked),
    };
  }, [snapshot, folder, intel]);
}
