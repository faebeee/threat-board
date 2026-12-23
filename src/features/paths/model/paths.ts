import type { AttackPath } from "@/shared/api";

/** The paths into one project, or into all of them when none is given. The backend sends the most severe first. */
export const pathsInto = (paths: AttackPath[], folderId: string | null): AttackPath[] => (folderId ? paths.filter((p) => p.folderId === folderId) : paths);
