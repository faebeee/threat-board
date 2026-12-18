import type { ReactNode } from "react";
import { SnapshotContext } from "./snapshotContext";
import type { Snapshot } from "./types";

/** Makes the current board available to every component below it, through `useSnapshot()`. */
export function SnapshotProvider({ snapshot, children }: { snapshot: Snapshot; children: ReactNode }) {
  return <SnapshotContext value={snapshot}>{children}</SnapshotContext>;
}
