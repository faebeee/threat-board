import { useState } from "react";
import { api, useSnapshot, type Folder, type TrackedSoftware } from "@/shared/api";
import { ChooseDialog, Confirm, Icon, StatusDot, useAction } from "@/shared/ui";
import { describeStatus, unconnected } from "../model/software";

export interface UnconnectedSoftwareProps {
  /** The project whose settings show the list, ticked at first in the dialog. */
  folder?: Folder;
}

const DOT = { bad: "error", warn: "warn", ok: "ok", quiet: "off" } as const;

/**
 * Software that was tracked before projects had their own and that no project's files name. It is still checked, and
 * waits here for the user to say which projects use it. Hidden once everything is connected.
 */
export function UnconnectedSoftware({ folder }: UnconnectedSoftwareProps) {
  const { software, folders } = useSnapshot();
  const run = useAction();
  const [connecting, setConnecting] = useState<TrackedSoftware | null>(null);
  const [removing, setRemoving] = useState<TrackedSoftware | null>(null);
  const waiting = unconnected(software.products);
  if (waiting.length === 0) return null;
  return (
    <div className="stack tight">
      <h3 className={folder ? undefined : "section-label"}>Connect to a project</h3>
      <p className="hint">Tracked before projects had their own software. It is still checked. Choose the projects that use it.</p>
      <ul className="list-box" aria-label="Software without a project">
        {waiting.map((p) => {
          const status = describeStatus(p);
          return (
            <li key={p.id}>
              <span className="grow">
                <span className="clip">
                  {p.name} {p.version && <span className="mono hint">{p.version}</span>}
                </span>
                <span className="status-text">
                  <StatusDot state={DOT[status.tone]} />
                  <span className={status.tone === "bad" ? "error-text clip" : "hint clip"}>{status.text}</span>
                </span>
              </span>
              <button className="btn small" onClick={() => setConnecting(p)} aria-label={`Connect ${p.name}`}>
                Connect…
              </button>
              <button className="icon-btn plain" aria-label={`Stop tracking ${p.name}`} onClick={() => setRemoving(p)}>
                <Icon name="x" size={14} />
              </button>
            </li>
          );
        })}
      </ul>
      {connecting && (
        <ChooseDialog
          title={`Which projects use ${connecting.name}?`}
          body="Each one gets its own entry, whose version you can change in the project settings."
          choices={folders.map((f) => ({ id: f.id, label: f.name }))}
          chosen={folder ? [folder.id] : []}
          action="Connect"
          onChoose={(ids) => run(api.connectSoftware(connecting.id, ids))}
          onClose={() => setConnecting(null)}
        />
      )}
      {removing && (
        <Confirm
          title={`Stop tracking ${removing.name}?`}
          body="Its risks leave the board. You can track it in a project later."
          action="Stop tracking"
          onConfirm={() => run(api.untrackSoftware("", removing.id))}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  );
}
