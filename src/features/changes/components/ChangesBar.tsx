import { api, type Changes } from "@/shared/api";
import { useAction } from "@/shared/ui";
import { describeChanges } from "../model/changes";
import { ago } from "@/shared/lib/format";

export interface ChangesBarProps {
  /** Changes of the projects in view. */
  changes: Changes;
  onOpen: () => void;
}

/** One line under the summary: what is new, more urgent or resolved since the board was last marked as seen. */
export function ChangesBar({ changes, onOpen }: ChangesBarProps) {
  const run = useAction();
  if (!changes.since) return null;
  const text = describeChanges(changes);
  return (
    <section className="changes-bar" aria-label="What changed">
      <span>
        <strong>{text || "Nothing changed"}</strong> <span className="muted">since you last marked the board as seen, {ago(changes.since)}</span>
      </span>
      {text && (
        <>
          <button className="btn small" onClick={onOpen}>
            Show changes
          </button>
          <button className="btn small ghost" onClick={() => run(api.markSeen())} title="Start comparing from now, for all projects">
            Mark as seen
          </button>
        </>
      )}
    </section>
  );
}
