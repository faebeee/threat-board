import { useState } from "react";
import { api, type SoftwareScope, type TrackedSoftware } from "@/shared/api";
import { Icon, StatusDot, useAction } from "@/shared/ui";
import { describeCoverage, describeStatus, SCOPES } from "../model/software";

export interface TrackedSoftwareRowProps {
  product: TrackedSoftware;
  /** Asks to stop tracking it. */
  onRemove: (product: TrackedSoftware) => void;
}

const DOT = { bad: "error", warn: "warn", ok: "ok", quiet: "off" } as const;

/** One tracked product in Settings: its version and where it is used, what is watched, and how it stands. */
export function TrackedSoftwareRow({ product: p, onRemove }: TrackedSoftwareRowProps) {
  const run = useAction();
  const [version, setVersion] = useState(p.setVersion);
  const status = describeStatus(p);
  const save = (v: string, scope: SoftwareScope) => {
    if (v.trim() === p.setVersion && scope === p.scope) return;
    run(api.updateSoftware(p.id, v.trim(), scope));
  };

  return (
    <li>
      <span className="grow">
        <span className="clip">
          {p.name} <span className="badge">{p.kind}</span>
        </span>
        <span className="hint clip">
          Watching {describeCoverage(p.covers)}
          {p.foundVersion && ` · found ${p.foundVersion}`}
          {p.projects.length > 0 && ` · used in ${p.projects.length === 1 ? "1 project" : `${p.projects.length} projects`}`}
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
        onBlur={() => save(version, p.scope)}
        onKeyDown={(e) => e.key === "Enter" && save(version, p.scope)}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
      />
      <select
        aria-label={`Where ${p.name} is used`}
        value={p.scope}
        onChange={(e) => save(version, (SCOPES.find((s) => s.id === e.target.value) ?? SCOPES[0]).id)}
      >
        {SCOPES.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
      <button className="icon-btn plain" aria-label={`Stop tracking ${p.name}`} onClick={() => onRemove(p)}>
        <Icon name="x" size={14} />
      </button>
    </li>
  );
}
