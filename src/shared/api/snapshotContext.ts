import { createContext, useContext } from "react";
import type { Snapshot } from "./types";

export const SnapshotContext = createContext<Snapshot | null>(null);

/** The current board. Only for components inside `<SnapshotProvider>`. */
export function useSnapshot(): Snapshot {
  const snapshot = useContext(SnapshotContext);
  if (!snapshot) throw new Error("useSnapshot needs a <SnapshotProvider> above it");
  return snapshot;
}
