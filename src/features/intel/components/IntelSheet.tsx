import { useSnapshot } from "@/shared/api";
import { Badge, CommandBox, ExternalLink, Icon, SeverityChip, Sheet } from "@/shared/ui";
import { ago, truncate } from "@/shared/lib/format";
import { folderName } from "@/shared/lib/folders";
import type { Evidence, IntelItem } from "../model/intel";
import { BAND_LABEL } from "@/shared/lib/urgency";
import { fixCommand, mustRemove } from "@/features/packages";
import { SEVERITY_LABEL } from "@/shared/lib/severity";

const EVIDENCE_LOOK: Record<Evidence["kind"], { icon: "check" | "x" | "alert"; color: string }> = {
  ok: { icon: "check", color: "var(--accent)" },
  no: { icon: "x", color: "var(--muted)" },
  unknown: { icon: "alert", color: "var(--med)" },
};

export interface IntelSheetProps {
  item: IntelItem;
  onPackage: (key: string) => void;
  onClose: () => void;
}

/** A report in full: why it got its rating, other reports of the same event, and the fix when a package is affected. */
export function IntelSheet({ item, onPackage, onClose }: IntelSheetProps) {
  const { folders } = useSnapshot();
  const row = item.rows[0];
  const command = row && fixCommand(row);
  return (
    <Sheet onClose={onClose}>
      <Sheet.Header>
        <Badge band={item.band}>{BAND_LABEL[item.band]}</Badge>
        {item.severity && item.severity !== "unknown" && <SeverityChip level={item.severity}>{SEVERITY_LABEL[item.severity]}</SeverityChip>}
        <span className="sheet-meta">
          {item.source} · {ago(item.published)}
        </span>
      </Sheet.Header>
      <Sheet.Body>
        <div className="stack tight">
          <Sheet.Title>{item.title}</Sheet.Title>
          <div className="chips">
            {item.cves.map((c) => (
              <span key={c} className="chip mono">
                {c}
              </span>
            ))}
            {item.exploited && <span className="chip hot">Exploited in the wild · CISA KEV</span>}
          </div>
        </div>
        {item.summary && <p className="lead pre-line">{truncate(item.summary, 1200)}</p>}

        <Sheet.Section title="Why this rating">
          {item.evidence.length ? (
            <ul className="evidence">
              {item.evidence.map((e, i) => (
                // Evidence lines have no identity of their own, and their order never changes.
                <li key={i}>
                  <Icon name={EVIDENCE_LOOK[e.kind].icon} color={EVIDENCE_LOOK[e.kind].color} />
                  <span>{e.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing in this report matches a package in {folders.length > 1 ? "your projects" : "this project"}.</p>
          )}
        </Sheet.Section>

        {item.related.length > 0 && (
          <Sheet.Section title="Related reports">
            <ul className="stack tight">
              {item.related.map((r) => (
                <li key={r.id}>
                  <ExternalLink href={r.url}>{r.title}</ExternalLink>{" "}
                  <span className="meta">
                    {r.source} · {ago(r.published)}
                  </span>
                </li>
              ))}
            </ul>
          </Sheet.Section>
        )}

        {row && (
          <Sheet.Section title="Fix">
            <p>
              {mustRemove(row)
                ? `Remove ${row.name} and rotate any secrets it could read.`
                : row.fix
                  ? `Update ${row.name} to ${row.fix} or later.`
                  : "No fixed version has been published yet."}
            </p>
            {command && <CommandBox command={command} />}
            {item.rows.map((r) => (
              <button key={r.key} className="link-btn" onClick={() => onPackage(r.key)}>
                Open {r.name} in {folderName(folders, r.folderId)}
              </button>
            ))}
          </Sheet.Section>
        )}
      </Sheet.Body>
      <Sheet.Footer>
        {item.url && (
          <ExternalLink href={item.url} className="btn">
            Open source <Icon name="external" size={14} />
          </ExternalLink>
        )}
        <span className="spacer" />
        <Sheet.Actions>
          <button className="btn">Close</button>
        </Sheet.Actions>
      </Sheet.Footer>
    </Sheet>
  );
}
