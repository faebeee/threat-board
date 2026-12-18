import { useState } from "react";
import { api, useSnapshot, type Folder } from "@/shared/api";
import { Confirm, Icon, StatusDot, useAction } from "@/shared/ui";
import { coverageGaps, describeFolder } from "@/shared/lib/folders";
import { PRIVACY_NOTE } from "@/shared/lib/privacy";

/** The monitored folders, with a way to show, remove and add them. */
export function ProjectsSettings({ onAdd }: { onAdd: () => void }) {
  const { folders } = useSnapshot();
  const run = useAction();
  const [removing, setRemoving] = useState<Folder | null>(null);
  return (
    <>
      <div className="stack tight">
        <h2>Projects</h2>
        <p className="hint">Each project is a folder on this computer. It is scanned again whenever a lockfile changes.</p>
      </div>
      <ul className="list-box">
        {folders.map((f) => (
          <li key={f.id}>
            <StatusDot state={f.error ? "error" : coverageGaps(f) ? "warn" : "ok"} />
            <span className="grow">
              <strong className="clip">{f.name}</strong>
              <span className="mono hint clip" title={f.path}>
                {f.path}
              </span>
              <span className="hint">{describeFolder(f)}</span>
            </span>
            <button className="btn small" onClick={() => run(api.reveal(f.id, ""))}>
              Show
            </button>
            <button className="btn small danger" onClick={() => setRemoving(f)} aria-label={`Remove ${f.name}`}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <div>
        <button className="btn" onClick={onAdd}>
          <Icon name="plus" size={14} /> Add project…
        </button>
      </div>
      <p className="hint">{PRIVACY_NOTE}</p>
      {removing && (
        <Confirm
          title={`Stop monitoring ${removing.name}?`}
          body="Its findings and the advisories you dismissed for it are removed from the board. The folder itself is not touched."
          action="Stop monitoring"
          onConfirm={() => run(api.removeFolder(removing.id))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
