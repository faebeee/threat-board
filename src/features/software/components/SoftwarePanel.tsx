import { useSnapshot } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { Panel, StatusDot } from "@/shared/ui";
import { describeStatus, needingAttention } from "../model/software";

export interface SoftwarePanelProps {
  /** Opens the software section of Settings. */
  onManage?: () => void;
  className?: string;
}

/** The overview's look at tracked software: what is vulnerable, out of support or behind. Hidden while nothing is tracked. */
export function SoftwarePanel({ onManage, className }: SoftwarePanelProps) {
  const { software } = useSnapshot();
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
        <span className="spacer" />
        {onManage && (
          <button className="link-btn" onClick={onManage}>
            Manage
          </button>
        )}
      </Panel.Header>
      <Panel.Body className="padded">
        {attention.length === 0 ? (
          <p className="status-text">
            <StatusDot /> Nothing to update in the software you track.
          </p>
        ) : (
          <ul className="software-list">
            {attention.slice(0, 5).map((p) => {
              const status = describeStatus(p);
              return (
                <li key={p.id}>
                  <StatusDot state={status.tone === "bad" ? "error" : "warn"} />
                  <span className="grow clip">
                    {p.name} <span className="mono hint">{p.version}</span>
                  </span>
                  <span className={status.tone === "bad" ? "error-text clip" : "hint clip"}>{status.text}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Panel.Body>
    </Panel>
  );
}
