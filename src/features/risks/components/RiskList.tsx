import { useState } from "react";
import { useSnapshot, type Risk } from "@/shared/api";
import { folderName } from "@/shared/lib/folders";
import { EmptyState, NewBadge, Panel, Table, Tabs } from "@/shared/ui";
import { describePlaces, filterRisks, isOpenRisk, openRisks, visibleKinds, type RiskFilter } from "../model/risks";
import { RiskLevel } from "./RiskLevel";

export interface RiskListProps {
  /** The risks of the projects in view, including dismissed ones. */
  risks: Risk[];
  query: string;
  showFolder: boolean;
  newKeys: Set<string>;
  onOpen: (key: string) => void;
}

/** The Other risks tab: secrets, workflows, new releases, end of life, install scripts, and what was found on this computer. */
export function RiskList({ risks, query, showFolder, newKeys, onOpen }: RiskListProps) {
  const { folders, settings } = useSnapshot();
  const [kind, setKind] = useState<RiskFilter>("all");
  const open = risks.filter(isOpenRisk);
  const dismissed = risks.length - open.length;
  const rows = filterRisks(risks, kind, query);
  return (
    <Tabs value={kind} onChange={setKind}>
      <Panel.Header sub>
        <Tabs.List label="Kind of risk">
          <Tabs.Tab value="all">To review {openRisks(risks).length}</Tabs.Tab>
          {visibleKinds(risks).map((k) => (
            <Tabs.Tab key={k.id} value={k.id}>
              {k.label} {open.filter((r) => r.kind === k.id).length}
            </Tabs.Tab>
          ))}
          {dismissed > 0 && <Tabs.Tab value="dismissed">Dismissed {dismissed}</Tabs.Tab>}
        </Tabs.List>
      </Panel.Header>
      <Tabs.Panel className="panel-body tbl-wrap">
        {rows.length === 0 ? (
          query.trim() ? (
            <EmptyState>
              <EmptyState.Text>Nothing matches your search.</EmptyState.Text>
            </EmptyState>
          ) : (
            <EmptyState allClear>
              <EmptyState.Title>Nothing found</EmptyState.Title>
              {kind === "release" && !settings.releaseDates && <EmptyState.Text>Release dates are turned off in Settings.</EmptyState.Text>}
            </EmptyState>
          )
        ) : (
          <Table>
            <Table.Head>
              <Table.Column>Risk</Table.Column>
              <Table.Column>Severity</Table.Column>
              <Table.Column>Where</Table.Column>
              {showFolder && <Table.Column>Project</Table.Column>}
            </Table.Head>
            <Table.Body>
              {rows.map((r) => (
                <Table.Row key={r.key} data-tier={r.severity === "critical" && isOpenRisk(r) ? "act" : undefined} onOpen={() => onOpen(r.key)}>
                  <Table.RowHeader>
                    {r.title} {newKeys.has(r.key) && <NewBadge />}
                    <span className="sub sans clip risk-detail">{r.dismissed ?? r.detail}</span>
                  </Table.RowHeader>
                  <Table.Cell>
                    <RiskLevel severity={r.severity} />
                  </Table.Cell>
                  <Table.Cell className="mono cell-place">{describePlaces(r.places)}</Table.Cell>
                  {showFolder && <Table.Cell className="muted">{folderName(folders, r.folderId)}</Table.Cell>}
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
      </Tabs.Panel>
    </Tabs>
  );
}
