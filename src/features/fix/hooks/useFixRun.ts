import { useEffect, useState } from "react";
import { onFixRun, unsubscribe, type FixRun } from "@/shared/api";

/**
 * The latest fix run for a target, kept live while it runs.
 * Snapshots carry the saved run; `fix` events carry its progress in between.
 */
export function useFixRun(fixes: FixRun[], target: string): FixRun | undefined {
  const saved = fixes.find((f) => f.target === target);
  const [live, setLive] = useState<FixRun>();
  useEffect(() => {
    const subscription = onFixRun((run) => {
      if (run.target === target) setLive(run);
    });
    return () => unsubscribe(subscription);
  }, [target]);
  return live && saved && live.id === saved.id ? live : saved;
}
