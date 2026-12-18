import type { Changes } from "@/shared/api";

/** The changes of one project, or of all when `folderId` is null. */
export function changesFor(changes: Changes, folderId: string | null): Changes {
  const own = <T extends { folderId: string }>(list: T[]) => list.filter((c) => !folderId || c.folderId === folderId);
  return { since: changes.since, new: own(changes.new), worse: own(changes.worse), resolved: own(changes.resolved) };
}

export const changeCount = (c: Changes): number => c.new.length + c.worse.length + c.resolved.length;

/** "2 new, 1 resolved"; empty when nothing changed. */
export function describeChanges(c: Changes): string {
  const parts = [
    c.new.length > 0 && `${c.new.length} new`,
    c.worse.length > 0 && `${c.worse.length} more urgent`,
    c.resolved.length > 0 && `${c.resolved.length} resolved`,
  ].filter(Boolean);
  return parts.join(", ");
}
