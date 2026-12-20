import { openExternal, type Upgrade } from "@/shared/api";
import { useAction } from "@/shared/ui";

export interface UpgradeNoteProps {
  upgrade: Upgrade;
  /** One short line for a table cell, without the link. */
  compact?: boolean;
}

const KIND: Record<Upgrade["kind"], string> = { major: "Major", minor: "Minor", patch: "Patch" };

/**
 * How big the step to the fix is (README "Upgrade risk"): patch, minor or major, whether it may break things, the
 * newest version when it is further on, and a link to the release notes.
 */
export function UpgradeNote({ upgrade: u, compact = false }: UpgradeNoteProps) {
  const run = useAction();
  if (compact)
    return (
      <span className="sub sans upgrade" data-breaking={u.breaking || undefined}>
        {u.kind} upgrade{u.breaking && " · may break"}
      </span>
    );
  return (
    <span className="upgrade-note" data-breaking={u.breaking || undefined}>
      <strong className="upgrade">
        {KIND[u.kind]} upgrade from {u.from}
        {u.breaking ? ", which may break things" : ""}
      </strong>
      {u.breaking ? ". Read the release notes and run your tests before you merge" : ". It should not change how the package behaves"}
      {u.latest && `. ${u.latest} is the newest release`}.{" "}
      {u.notes && (
        <button className="link-btn" onClick={() => run(openExternal(u.notes))}>
          Release notes
        </button>
      )}
    </span>
  );
}
