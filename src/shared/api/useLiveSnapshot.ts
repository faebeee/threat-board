import { useCallback, useEffect, useState } from "react";
import { api } from "./client";
import { isDemo, onDemoChange } from "./demo";
import { onChanged, onProgress, unsubscribe } from "./events";
import type { Snapshot } from "./types";

export interface LiveSnapshot {
  /** Null until the first snapshot has loaded. */
  snapshot: Snapshot | null;
  /** What the backend is doing, or an empty string when it is idle. */
  progress: string;
}

/**
 * Loads the board and reloads it whenever the backend reports a change, or demo mode is turned on or off.
 * Subscriptions start before the first load, so no change can slip in between. In demo mode the backend's progress
 * is not shown, so a check of your real projects does not appear on the demo board.
 */
export function useLiveSnapshot(): LiveSnapshot {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [progress, setProgress] = useState("");
  const load = useCallback(() => {
    api.snapshot().then(setSnapshot, (e: unknown) => console.error("Could not load the board", e));
  }, []);

  useEffect(() => {
    const subscriptions = [onChanged(load), onProgress((message) => setProgress(isDemo() ? "" : message))];
    const offDemo = onDemoChange(() => {
      setProgress("");
      load();
    });
    void Promise.all(subscriptions).then(load);
    return () => {
      subscriptions.forEach(unsubscribe);
      offDemo();
    };
  }, [load]);

  return { snapshot, progress };
}
