import { useState } from "react";
import { useSnapshot, type AttackPath } from "@/shared/api";
import { parseSummaryLink, type SheetTarget } from "@/shared/lib/links";
import { plural } from "@/shared/lib/format";
import { SEVERITY_LABEL, SEVERITY_SHORT } from "@/shared/lib/severity";
import { Panel, SeverityChip } from "@/shared/ui";
import { pathsInto } from "../model/paths";

export interface AttackPathsProps {
  /** Shows the paths into one project; all projects when null. */
  folderId: string | null;
  /** Opens the finding behind a step. */
  onOpen: (target: SheetTarget | null) => void;
  className?: string;
}

/** Paths shown before "Show all". */
const FIRST = 3;

/**
 * Possible ways in: findings that together lead from what an outsider can reach to what they would get, each with
 * the one fix that breaks it. Hidden while there is none.
 */
export function AttackPaths({ folderId, onOpen, className }: AttackPathsProps) {
  const { attackPaths, folders } = useSnapshot();
  const [all, setAll] = useState(false);
  const paths = pathsInto(attackPaths, folderId);
  if (paths.length === 0) return null;
  const project = (p: AttackPath) => (folderId ? "" : (folders.find((f) => f.id === p.folderId)?.name ?? ""));
  return (
    <Panel className={className}>
      <Panel.Header>
        <div className="stack tight">
          <Panel.Title>Possible attack paths</Panel.Title>
          <span className="meta">Findings that together make a way in. The links between them are inferred from your files, not proven.</span>
        </div>
      </Panel.Header>
      <Panel.Body className="padded stack">
        <ul className="attack-paths" aria-label="Possible attack paths">
          {(all ? paths : paths.slice(0, FIRST)).map((p) => (
            <li key={p.id} data-level={p.severity}>
              <div className="attack-path-head">
                <SeverityChip level={p.severity}>
                  <span aria-hidden="true">{SEVERITY_SHORT[p.severity]}</span>
                  <span className="sr">{SEVERITY_LABEL[p.severity]}</span>
                </SeverityChip>
                <strong>{p.title}</strong>
                {project(p) && <span className="meta">{project(p)}</span>}
              </div>
              <ol aria-label="Steps">
                {p.steps.map((s, i) => (
                  <li key={i}>
                    {s.link ? (
                      <button className="link-btn" onClick={() => onOpen(parseSummaryLink(s.link))}>
                        {s.text}
                      </button>
                    ) : (
                      s.text
                    )}
                  </li>
                ))}
              </ol>
              <p className="attack-path-fix">
                <span className="section-label">Breaks it</span> {p.fix}
              </p>
            </li>
          ))}
        </ul>
        {paths.length > FIRST && !all && (
          <button className="link-btn" onClick={() => setAll(true)}>
            Show all {plural(paths.length, "path")}
          </button>
        )}
      </Panel.Body>
    </Panel>
  );
}
