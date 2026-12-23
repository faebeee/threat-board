import { useState } from "react";
import { api, type TrackedSoftware } from "@/shared/api";
import { Icon, StatusDot, useAction } from "@/shared/ui";
import { describeCoverage, describeStatus } from "../model/software";

export interface TrackedSoftwareRowProps {
  product: TrackedSoftware;
  /** Asks to stop tracking it. */
  onRemove: (product: TrackedSoftware) => void;
}

const DOT = { bad: "error", warn: "warn", ok: "ok", quiet: "off" } as const;

/** One product a project uses: its version, what is watched, and how it stands. */
export function TrackedSoftwareRow({ product: p, onRemove }: TrackedSoftwareRowProps) {
  const run = useAction();
  const [version, setVersion] = useState(p.setVersion);
  const status = describeStatus(p);
  const save = () => {
    if (version.trim() !== p.setVersion) run(api.updateSoftware(p.folderId, p.id, version.trim()));
  };

  return (
    <li>
      <span className="grow">
        <span className="clip">
          {p.name} <span className="badge">{p.kind}</span>
        </span>
        <span className="hint clip">
          Watching {describeCoverage(p.covers)}
          {p.foundVersion && ` · ${p.foundVersion} on this computer`}
          {p.projects.includes(p.folderId) && " · named in the project's files"}
        </span>
        <span className="status-text">
          <StatusDot state={DOT[status.tone]} />
          <span className={status.tone === "bad" ? "error-text clip" : "hint clip"}>{status.text}</span>
        </span>
      </span>
      <input
        className="software-version mono"
        aria-label={`Version of ${p.name}`}
        placeholder={p.foundVersion || "Version"}
        value={version}
        onChange={(e) => setVersion(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && save()}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
      />
      <button className="icon-btn plain" aria-label={`Stop tracking ${p.name}`} onClick={() => onRemove(p)}>
        <Icon name="x" size={14} />
      </button>
    </li>
  );
}
