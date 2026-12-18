import type { PackageRow } from "@/shared/api";
import { useCopy } from "@/shared/ui";
import { actionTitle, fixCommand } from "@/features/packages";

export interface TopActionProps {
  /** The most urgent finding, if there is one. */
  row: PackageRow | undefined;
  /** Installed packages that were checked, and how many still wait for a check. */
  checked: number;
  waiting: number;
  onOpen: (key: string) => void;
}

/** The one thing to do first, with its command to copy. Without findings it shows how much was checked. */
export function TopAction({ row, checked, waiting, onOpen }: TopActionProps) {
  const copy = useCopy();
  const command = row && fixCommand(row);
  return (
    <div className="top-action">
      <div className="what">
        <span className="section-label">{row ? "Top action" : "Coverage"}</span>
        {row ? (
          <span className="clip">
            <strong>{actionTitle(row)}</strong>
            <span className="muted"> · {row.reason}</span>
          </span>
        ) : (
          <span>
            {checked.toLocaleString("en")} packages checked{waiting > 0 ? `, ${waiting} still waiting` : ""}
          </span>
        )}
      </div>
      {row &&
        (command ? (
          <button className="btn primary breathe" onClick={() => void copy(command)} title={command}>
            Copy fix
          </button>
        ) : (
          <button className="btn" onClick={() => onOpen(row.key)}>
            Open
          </button>
        ))}
    </div>
  );
}
