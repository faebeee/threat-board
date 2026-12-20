import { useState } from "react";
import { api, useSnapshot, type PackageRow } from "@/shared/api";
import { Badge, Confirm, DismissSelect, Sheet, SeverityChip, useAction, FileLinks } from "@/shared/ui";
import { plural } from "@/shared/lib/format";
import { folderName } from "@/shared/lib/folders";
import { DISMISS_REASONS, lockfilesOf, mustRemove, openAdvisories, tierLabel, versionsOf, ACTIONS_ECOSYSTEM } from "../model/packages";
import { isSerious, SEVERITY_LABEL } from "@/shared/lib/severity";
import { decision } from "@/shared/lib/triage";
import { FixPanel } from "@/features/fix";
import { AdvisoryItem } from "./AdvisoryItem";
import { UpgradeNote } from "./UpgradeNote";

export interface PackageSheetProps {
  row: PackageRow;
  onClose: () => void;
}

/** Everything about one vulnerable package: what is installed, how to fix it, where it is used and each advisory. */
export function PackageSheet({ row, onClose }: PackageSheetProps) {
  const { folders } = useSnapshot();
  const run = useAction();
  const [removing, setRemoving] = useState(false);
  const folder = folders.find((f) => f.id === row.folderId);
  const open = openAdvisories(row);
  const dismissed = row.advisories.filter((a) => a.dismissed);
  const dismiss = (ids: string[], reason: string, reviewDays: number) => run(api.dismiss(row.key, ids, decision(DISMISS_REASONS, reason, reviewDays)));
  const advisoryList = (list: typeof open) => (
    <ul className="advisory-list">
      {list.map((a) => (
        <AdvisoryItem
          key={a.id}
          advisory={a}
          folderId={row.folderId}
          onDismiss={(reason, days) => dismiss([a.id], reason, days)}
          onRestore={() => run(api.restore(row.key, [a.id]))}
        />
      ))}
    </ul>
  );

  return (
    <Sheet
      onClose={onClose}
      overlay={
        removing &&
        folder && (
          <Confirm
            title={`Stop monitoring ${folder.name}?`}
            body="Its findings and the advisories you dismissed for it are removed from the board. The folder itself is not touched."
            action="Stop monitoring"
            onConfirm={() => run(api.removeFolder(folder.id))}
            onClose={() => setRemoving(false)}
          />
        )
      }
    >
      <Sheet.Header>
        {row.tier !== "dismissed" && <Badge band={row.tier === "act" ? "act" : isSerious(row.severity) ? "today" : "week"}>{tierLabel(row.tier)}</Badge>}
        <SeverityChip level={row.severity}>{row.malware ? "Malware" : SEVERITY_LABEL[row.severity]}</SeverityChip>
        <span className="sheet-meta">{folderName(folders, row.folderId)}</span>
      </Sheet.Header>
      <Sheet.Body>
        <div className="stack tight">
          <Sheet.Title className="code-title">{row.name}</Sheet.Title>
          <p className="lead">{row.reason}.</p>
        </div>
        <dl className="facts">
          <dt>Installed</dt>
          <dd>
            <span className="mono">{versionsOf(row).join(", ")}</span> <span className="muted">in {lockfilesOf(row).join(", ")}</span>
          </dd>
          <dt>Fix</dt>
          <dd>
            {mustRemove(row) ? "Remove this package" : row.fix ? `Update to ${row.fix} or later` : "No fixed version published yet"}
            {row.fix && row.unfixed > 0 && <span className="muted">. {plural(row.unfixed, "advisory has", "advisories have")} no fix yet</span>}
            {row.fix && !row.direct && !row.malware && (
              <span className="muted">. You don't depend on it directly, so update the package that brings it in or override the version</span>
            )}
            {row.upgrade && !mustRemove(row) && (
              <span className="upgrade-line">
                <UpgradeNote upgrade={row.upgrade} />
              </span>
            )}
          </dd>
          <dt>Imported</dt>
          <dd>
            {row.importCount > 0 ? (
              <>
                In {plural(row.importCount, "file")}
                <FileLinks
                  folderId={row.folderId}
                  files={row.imports.map((i) => ({ path: i.path, line: i.line, note: i.test ? "(test)" : undefined }))}
                  total={row.importCount}
                />
              </>
            ) : row.traceable ? (
              <span className="muted">No import found in this folder's source files. It may still run as a tool or through another package</span>
            ) : (
              <span className="muted">
                {row.ecosystem === ACTIONS_ECOSYSTEM ? "Runs in your workflows" : `Imports can't be traced for ${row.ecosystem} packages`}
              </span>
            )}
          </dd>
        </dl>
        {row.fix && !mustRemove(row) && open.length > 0 && <FixPanel key={row.key} target={row.key} />}
        {open.length > 0 && <Sheet.Section title={plural(open.length, "advisory", "advisories")}>{advisoryList(open)}</Sheet.Section>}
        {dismissed.length > 0 && <Sheet.Section title="Dismissed">{advisoryList(dismissed)}</Sheet.Section>}
      </Sheet.Body>
      <Sheet.Footer>
        {open.length > 1 && (
          <DismissSelect
            label="Dismiss all"
            reasons={DISMISS_REASONS}
            onDismiss={(reason, days) =>
              dismiss(
                open.map((a) => a.id),
                reason,
                days,
              )
            }
          />
        )}
        <span className="spacer" />
        {folder && (
          <button className="btn ghost" onClick={() => setRemoving(true)} title="Stop monitoring this project">
            Stop monitoring {folder.name}
          </button>
        )}
      </Sheet.Footer>
    </Sheet>
  );
}
