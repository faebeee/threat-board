import { useSnapshot, type ImageRow } from "@/shared/api";
import { FileLinks, SeverityChip, Sheet } from "@/shared/ui";
import { ago } from "@/shared/lib/format";
import { folderName } from "@/shared/lib/folders";
import { SEVERITY_SHORT } from "@/shared/lib/severity";
import { ImageScanResult } from "./ImageScanResult";

/** Details of a container image: where it is used, notes, and the system packages Trivy found. */
export function ImageSheet({ row, onClose }: { row: ImageRow; onClose: () => void }) {
  const { folders, hasTrivy } = useSnapshot();
  const s = row.scan;
  const total = s ? s.critical + s.high + s.other : 0;
  return (
    <Sheet onClose={onClose}>
      <Sheet.Header>
        <span className="sheet-meta">Container image · {folderName(folders, row.folderId)}</span>
      </Sheet.Header>
      <Sheet.Body>
        <Sheet.Title className="code-title wrap-anywhere">{row.image}</Sheet.Title>
        <Sheet.Section title="Used in">
          <FileLinks folderId={row.folderId} files={row.places} />
        </Sheet.Section>
        {(row.notes.length > 0 || row.floating) && (
          <Sheet.Section title="Notes">
            {row.notes.map((n) => (
              <p key={n}>{n}.</p>
            ))}
            {row.floating && <p>The image has no fixed version. Use a version tag, so that a rebuild gives you the same image.</p>}
          </Sheet.Section>
        )}
        <Sheet.Section title="System packages">
          <ImageScanResult row={row} canScan={hasTrivy} />
          {s && s.at > 0 && !s.error && (
            <p className="hint">
              Scanned {ago(s.at)} with Trivy on this computer.{" "}
              {total > 0 &&
                (s.fixable > 0
                  ? `${s.fixable} of ${total} are fixed in newer packages, so a newer base image or a rebuild helps.`
                  : "None of them has a fix yet.")}
            </p>
          )}
          {s && s.top.length > 0 && (
            <ul className="advisory-list">
              {s.top.map((v) => (
                <li key={`${v.id}${v.package}`}>
                  <span>
                    <SeverityChip level={v.severity}>{SEVERITY_SHORT[v.severity]}</SeverityChip> <span className="mono">{v.package}</span> {v.title}
                  </span>
                  <span className="meta">
                    {v.id} · {v.installed} · {v.fixed ? `fixed in ${v.fixed}` : "no fix yet"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {s && total > s.top.length && s.top.length > 0 && <p className="hint">Showing the {s.top.length} most severe.</p>}
        </Sheet.Section>
      </Sheet.Body>
    </Sheet>
  );
}
