import { useEffect, useState } from "react";
import { api, useSnapshot, type LevelHistory } from "@/shared/api";

/** Every project's recorded threat levels; null until loaded, and an empty list when loading fails. Loaded again after each check. */
export function useThreatHistories(): LevelHistory[] | null {
  const { lastCheck } = useSnapshot();
  const [histories, setHistories] = useState<LevelHistory[] | null>(null);
  useEffect(() => {
    let current = true;
    api.threatHistory().then(
      (all) => current && setHistories(all),
      () => current && setHistories([]),
    );
    return () => {
      current = false;
    };
  }, [lastCheck]);
  return histories;
}
