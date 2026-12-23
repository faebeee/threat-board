import { useSnapshot } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { Panel, StatusDot } from "@/shared/ui";
import { describeStatus, needingAttention } from "../model/software";
import { UnconnectedSoftware } from "./UnconnectedSoftware";

export interface SoftwarePanelProps {
  /** Opens the software section of a project's settings. */
  onManage?: (folderId: string) => void;
  className?: string;
}

/**
 * The overview's look at the software of every project: what is vulnerable, out of support or behind, and what still
 * has to be connected to a project. Hidden while nothing is tracked.
 */
export function SoftwarePanel({ onManage, className }: SoftwarePanelProps) {
  const { software, folders } = useSnapshot();
  if (software.products.length === 0) return null;
  const attention = needingAttention(software.products);
  return (
    <Panel className={className}>
      <Panel.Header>
        <div className="stack tight">
          <Panel.Title>Your software</Panel.Title>
          <span className="meta">
            {plural(software.products.length, "product")} tracked
            {software.suggestions.length > 0 && ` · ${plural(software.suggestions.length, "suggestion")}`}
          </span>
        </div>
      </Panel.Header>
      <Panel.Body className="padded stack">
        {attention.length === 0 ? (
          <p className="status-text">
            <StatusDot /> Nothing to update in the software you track.
          </p>
        ) : (
          <ul className="service-list endpoint-list" aria-label="Software that needs a look">
            {attention.slice(0, 5).map((p) => {
              const status = describeStatus(p);
              const project = folders.find((f) => f.id === p.folderId);
              return (
                <li key={`${p.folderId}|${p.id}`}>
                  <div className="service-head">
                    <StatusDot state={status.tone === "bad" ? "error" : "warn"} />
                    <span>
                      {p.name} <span className="mono hint">{p.version}</span>
                    </span>
                    <span className={status.tone === "bad" ? "error-text" : "hint"}>{status.text}</span>
                    {project && onManage && (
                      <button className="link-btn" onClick={() => onManage(project.id)} aria-label={`${p.name}: open the software of ${project.name}`}>
                        {project.name}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <UnconnectedSoftware />
      </Panel.Body>
    </Panel>
  );
}
