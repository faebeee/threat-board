import { useSnapshot, type PackageRow } from "@/shared/api";
import { PackageTableRow } from "@/features/packages";
import { EmptyState, Panel, Table } from "@/shared/ui";

export interface ActNowPanelProps {
  /** The most urgent open findings. */
  rows: PackageRow[];
  /** All open findings in view, for the count. */
  total: number;
  newKeys: Set<string>;
  onOpen: (key: string) => void;
  onShowAll: () => void;
}

/** "Act now" on the overview: the few findings to deal with first, each opening its details. */
export function ActNowPanel({ rows, total, newKeys, onOpen, onShowAll }: ActNowPanelProps) {
  const { folders } = useSnapshot();
  const name = (id: string) => folders.find((f) => f.id === id)?.name ?? "";
  return (
    <Panel className="act-now">
      <Panel.Header>
        <Panel.Title>Act now</Panel.Title>
        <span className="meta">
          {rows.length} of {total} open findings
        </span>
        <span className="spacer" />
        <button className="link-btn" onClick={onShowAll}>
          All findings on the board
        </button>
      </Panel.Header>
      <Panel.Body className="tbl-wrap">
        {rows.length === 0 ? (
          <EmptyState allClear>
            <EmptyState.Title>Nothing to act on</EmptyState.Title>
            <EmptyState.Text>Every installed package was checked and none has an open finding.</EmptyState.Text>
          </EmptyState>
        ) : (
          <Table>
            <Table.Head>
              <Table.Column>Package</Table.Column>
              <Table.Column>Installed → fix</Table.Column>
              <Table.Column>Severity</Table.Column>
              <Table.Column>Advisory</Table.Column>
              <Table.Column>Path</Table.Column>
              <Table.Column>Project</Table.Column>
            </Table.Head>
            <Table.Body>
              {rows.map((row) => (
                <PackageTableRow
                  key={row.key}
                  row={row}
                  folderName={name(row.folderId)}
                  isNew={newKeys.has(row.key)}
                  selected={false}
                  onOpen={() => onOpen(row.key)}
                />
              ))}
            </Table.Body>
          </Table>
        )}
      </Panel.Body>
    </Panel>
  );
}
