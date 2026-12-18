import { describePlaces } from "@/features/risks";
import { useSnapshot, type ImageRow } from "@/shared/api";
import { folderName } from "@/shared/lib/folders";
import { EmptyState, ExternalLink, Panel, Table } from "@/shared/ui";
import { filterImages, imageNotes } from "../model/images";
import { ImageScanResult } from "./ImageScanResult";

export interface ContainerListProps {
  images: ImageRow[];
  query: string;
  showFolder: boolean;
  onOpen: (key: string) => void;
}

/** The Containers tab: images from Dockerfiles, compose files and workflows. */
export function ContainerList({ images, query, showFolder, onOpen }: ContainerListProps) {
  const { folders, hasTrivy } = useSnapshot();
  const rows = filterImages(images, query);
  return (
    <>
      {!hasTrivy && images.length > 0 && (
        <Panel.Header>
          <span className="hint">
            To check the system packages inside these images, install the free scanner <ExternalLink href="https://trivy.dev">Trivy</ExternalLink>, for example
            with <span className="mono">brew install trivy</span>, then press Check now. It runs on this computer.
          </span>
        </Panel.Header>
      )}
      <Panel.Body className="tbl-wrap">
        {rows.length === 0 ? (
          <EmptyState>
            <EmptyState.Text>
              {query.trim() ? "Nothing matches your search." : "No container images found in Dockerfiles, compose files or workflows."}
            </EmptyState.Text>
          </EmptyState>
        ) : (
          <Table>
            <Table.Head>
              <Table.Column>Image</Table.Column>
              <Table.Column>Used in</Table.Column>
              <Table.Column>Vulnerabilities</Table.Column>
              {showFolder && <Table.Column>Project</Table.Column>}
            </Table.Head>
            <Table.Body>
              {rows.map((i) => (
                <Table.Row key={i.key} onOpen={() => onOpen(i.key)}>
                  <Table.RowHeader>
                    <span className="mono wrap-anywhere">{i.image}</span>
                    {(i.floating || i.notes.length > 0) && <span className="sub sans image-notes">{imageNotes(i)}</span>}
                  </Table.RowHeader>
                  <Table.Cell className="mono cell-place">{describePlaces(i.places)}</Table.Cell>
                  <Table.Cell>
                    <ImageScanResult row={i} canScan={hasTrivy} />
                  </Table.Cell>
                  {showFolder && <Table.Cell className="muted">{folderName(folders, i.folderId)}</Table.Cell>}
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
      </Panel.Body>
    </>
  );
}
