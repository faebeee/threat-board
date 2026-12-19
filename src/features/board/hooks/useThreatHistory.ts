import { useEffect, useState } from "react";
import { api, useSnapshot, type LevelPoint } from "@/shared/api";

/** A project's recorded threat levels, oldest first; null until loaded. Loaded again after each check. */
export function useThreatHistory(folderId: string | null): LevelPoint[] | null {
  const { lastCheck } = useSnapshot();
  const [points, setPoints] = useState<{ id: string | null; list: LevelPoint[] } | null>(null);
  useEffect(() => {
    if (!folderId) return;
    let current = true;
    api.threatHistory().then(
      (all) => current && setPoints({ id: folderId, list: all.find((h) => h.folderId === folderId)?.points ?? [] }),
      () => current && setPoints({ id: folderId, list: [] }),
    );
    return () => {
      current = false;
    };
  }, [folderId, lastCheck]);
  // A list loaded for another project is not this one's.
  return points && points.id === folderId ? points.list : null;
}
