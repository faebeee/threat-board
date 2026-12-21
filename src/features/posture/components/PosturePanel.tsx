import { useSnapshot } from "@/shared/api";
import { Panel, Table } from "@/shared/ui";
import { checkedShare, days, longestExploited, openWithTarget, overdue, percent, years } from "../model/posture";
import { PostureSections } from "./PostureSections";

/**
 * The overview's "Security posture" panel (DESIGN_SPEC.md §16.17): the posture of all projects together, then one
 * row per project to compare them, when there is more than one.
 */
export function PosturePanel({ className }: { /** Places the panel in the overview's grid. */ className?: string }) {
  const { posture, folders } = useSnapshot();
  const name = (id: string) => folders.find((f) => f.id === id)?.name ?? id;
  return (
    <Panel className={className}>
      <Panel.Header>
        <div className="stack tight">
          <Panel.Title>Security posture</Panel.Title>
          <span className="meta">All projects: how long findings stay open, what you install, and what the checks saw</span>
        </div>
      </Panel.Header>
      <Panel.Body className="padded">
        <PostureSections posture={posture.all} scope="all projects" />
        {posture.projects.length > 1 && (
          <section className="ps-by" aria-label="Posture by project">
            <h3 className="section-label">By project</h3>
            <Table className="ps-table">
              <Table.Head>
                <Table.Column>Project</Table.Column>
                <Table.Column>Past target</Table.Column>
                <Table.Column>Exploited</Table.Column>
                <Table.Column>Chance</Table.Column>
                <Table.Column>Packages</Table.Column>
                <Table.Column>Install scripts</Table.Column>
                <Table.Column>Behind</Table.Column>
                <Table.Column>Checked</Table.Column>
              </Table.Head>
              <Table.Body>
                {posture.projects.map((p) => {
                  const exploited = longestExploited(p);
                  return (
                    <Table.Row key={p.folderId}>
                      <Table.RowHeader>{name(p.folderId)}</Table.RowHeader>
                      <Table.Cell>{openWithTarget(p) === 0 ? "—" : `${overdue(p)} of ${openWithTarget(p)}`}</Table.Cell>
                      <Table.Cell>{p.exposure.exploited.length === 0 ? "—" : `${p.exposure.exploited.length}, ${days(exploited)}`}</Table.Cell>
                      <Table.Cell>{p.exposure.scored > 0 ? percent(p.exposure.chance) : "—"}</Table.Cell>
                      <Table.Cell>{p.surface.packages.toLocaleString("en")}</Table.Cell>
                      <Table.Cell>{p.surface.scripts.toLocaleString("en")}</Table.Cell>
                      <Table.Cell>{p.surface.dated > 0 ? years(p.surface.libyears) : "—"}</Table.Cell>
                      <Table.Cell>{percent(checkedShare(p.coverage))}</Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </Table>
          </section>
        )}
      </Panel.Body>
    </Panel>
  );
}
