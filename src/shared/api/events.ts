import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { FixRun } from "./types";

/** Events the backend emits (`app.emit` in `src-tauri/src/engine.rs`). */
export const EVENTS = {
  /** Something on the board changed; load a new snapshot. */
  changed: "changed",
  /** What the backend is doing right now; an empty message means it is idle. */
  progress: "progress",
  /** A fix run made progress. */
  fix: "fix",
} as const;

/** Each subscription resolves with a function that ends it. */
export const onChanged = (handler: () => void): Promise<UnlistenFn> => listen(EVENTS.changed, handler);

export const onProgress = (handler: (message: string) => void): Promise<UnlistenFn> =>
  listen<{ message: string }>(EVENTS.progress, (e) => handler(e.payload.message));

export const onFixRun = (handler: (run: FixRun) => void): Promise<UnlistenFn> => listen<FixRun>(EVENTS.fix, (e) => handler(e.payload));

/** Ends a subscription once it has started, also when the component unmounted first. */
export const unsubscribe = (subscription: Promise<UnlistenFn>) => void subscription.then((off) => off());
