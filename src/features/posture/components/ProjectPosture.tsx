import { useSnapshot } from "@/shared/api";
import { PostureSections } from "./PostureSections";

export interface ProjectPostureProps {
  folderId: string;
  /** The project's name, for the names screen readers hear. */
  name: string;
}

/** The security posture of one project, as a band of the project detail (DESIGN_SPEC.md §16.13). Nothing while it is not known. */
export function ProjectPosture({ folderId, name }: ProjectPostureProps) {
  const posture = useSnapshot().posture.projects.find((p) => p.folderId === folderId);
  if (!posture) return null;
  return (
    <section className="ps-band" aria-label={`Security posture of ${name}`}>
      <h2 className="ps-title">Security posture</h2>
      <PostureSections posture={posture} scope={name} />
    </section>
  );
}
