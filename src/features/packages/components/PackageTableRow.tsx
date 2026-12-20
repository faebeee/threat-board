import type { PackageRow } from "@/shared/api";
import { NewBadge, SeverityChip, Table } from "@/shared/ui";
import { plural } from "@/shared/lib/format";
import { leadAdvisory, mustRemove, openAdvisories, versionsOf } from "../model/packages";
import { SEVERITY_SHORT } from "@/shared/lib/severity";
import { UpgradeNote } from "./UpgradeNote";

export interface PackageTableRowProps {
  row: PackageRow;
  /** Name of the project, shown when the board lists all projects. */
  folderName?: string;
  /** Appeared since the board was last marked as seen. */
  isNew: boolean;
  selected: boolean;
  onOpen: () => void;
}

/** One vulnerable package: what is installed, the fix, the worst advisory and how it is reached. */
export function PackageTableRow({ row, folderName, isNew, selected, onOpen }: PackageTableRowProps) {
  const open = openAdvisories(row);
  const lead = leadAdvisory(row);
  return (
    <Table.Row data-tier={row.tier} selected={selected} onOpen={onOpen}>
      <Table.RowHeader>
        <span className="mono">{row.name}</span> {isNew && <NewBadge />}
        <span className="sub">
          {row.ecosystem} · {row.installs[0]?.lockfile}
        </span>
      </Table.RowHeader>
      <Table.Cell className="mono cell-version">
        <span className="ver-old">{versionsOf(row).join(", ")}</span>
        {" → "}
        {mustRemove(row) ? (
          <span className="ver-remove">remove</span>
        ) : row.fix ? (
          <span className="ver-new">{row.fix}</span>
        ) : (
          <span className="muted">no fix</span>
        )}
        {row.upgrade && !mustRemove(row) && <UpgradeNote upgrade={row.upgrade} compact />}
      </Table.Cell>
      <Table.Cell>
        <SeverityChip level={row.severity}>
          {SEVERITY_SHORT[row.severity]}
          {lead?.score ? ` ${lead.score.toFixed(1)}` : ""}
        </SeverityChip>
      </Table.Cell>
      <Table.Cell className="cell-advisory">
        <span className="mono cell-small">{lead?.cve ?? lead?.id}</span>
        {open.length > 1 && <span className="muted"> +{open.length - 1}</span>}
        <span className="sub sans clip">
          {row.malware ? (
            <span className="hot">{mustRemove(row) ? "Malicious package" : "Compromised by attackers"}</span>
          ) : row.exploited ? (
            <span className="hot">Exploited in attacks · </span>
          ) : null}
          {!row.malware && lead?.summary}
        </span>
      </Table.Cell>
      <Table.Cell>
        <span className={row.direct ? "path-direct" : "path-other"}>{row.dev ? "dev" : row.direct ? "direct" : "transitive"}</span>
        <span className="sub">{row.importCount > 0 ? plural(row.importCount, "import") : row.traceable ? "not imported" : ""}</span>
      </Table.Cell>
      {folderName !== undefined && <Table.Cell className="muted">{folderName}</Table.Cell>}
    </Table.Row>
  );
}
