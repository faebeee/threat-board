import { useSnapshot, type ExposureAnswer } from "@/shared/api";
import { folderName } from "@/shared/lib/folders";
import { Table } from "@/shared/ui";
import { describeSpan, summarize } from "../model/history";

export interface ExposureResultsProps {
  answer: ExposureAnswer;
}

/** What a history search found: one row for each time a matching version was in a lockfile. */
export function ExposureResults({ answer }: ExposureResultsProps) {
  const { folders } = useSnapshot();
  return (
    <div className="stack tight">
      <p className="lead" role="status">
        {summarize(answer.hits, answer.searched.length)}
      </p>
      {answer.hits.length > 0 && (
        <>
          <Table>
            <Table.Head>
              <Table.Column>Project</Table.Column>
              <Table.Column>Lockfile</Table.Column>
              <Table.Column>Version</Table.Column>
              <Table.Column>In the lockfile</Table.Column>
              <Table.Column>On install</Table.Column>
            </Table.Head>
            <Table.Body>
              {answer.hits.map((h) => (
                <Table.Row key={`${h.folderId}|${h.lockfile}|${h.version}|${h.from}`} data-tier={h.until === 0 ? "act" : undefined}>
                  <Table.RowHeader>{folderName(folders, h.folderId)}</Table.RowHeader>
                  <Table.Cell className="mono">{h.lockfile}</Table.Cell>
                  <Table.Cell className="mono">
                    {h.name} {h.version}
                  </Table.Cell>
                  <Table.Cell>{describeSpan(h)}</Table.Cell>
                  <Table.Cell className="muted">{h.script ? "Runs a script" : ""}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
          <p className="hint">
            Times are when the change was committed on the current branch, not when someone installed it. Anyone who installed dependencies in that time,
            including CI, may have run it.
          </p>
        </>
      )}
    </div>
  );
}
