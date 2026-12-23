import { useSnapshot } from "@/shared/api";
import { plural } from "@/shared/lib/format";
import { ExternalLink, Panel, StatusDot } from "@/shared/ui";
import { byState, describeEndpoint } from "../model/endpoints";

export interface EndpointsPanelProps {
  /** Opens the endpoints section of a project's settings. */
  onManage?: (folderId: string) => void;
  className?: string;
}

/** The overview's look at your own web addresses, the ones with a problem first. Hidden while none is watched. */
export function EndpointsPanel({ onManage, className }: EndpointsPanelProps) {
  const { endpoints, folders } = useSnapshot();
  if (endpoints.length === 0) return null;
  const up = endpoints.filter((e) => e.status === "ok").length;
  return (
    <Panel className={className}>
      <Panel.Header>
        <div className="stack tight">
          <Panel.Title>Your endpoints</Panel.Title>
          <span className="meta">
            {up} of {plural(endpoints.length, "endpoint")} up
          </span>
        </div>
      </Panel.Header>
      <Panel.Body className="padded">
        <ul className="service-list endpoint-list" aria-label="Your endpoints">
          {byState(endpoints).map((e) => {
            const { state, text } = describeEndpoint(e);
            const project = folders.find((f) => f.id === e.folderId);
            return (
              <li key={e.id}>
                <div className="service-head">
                  <StatusDot state={state} />
                  <ExternalLink href={e.url}>{e.name}</ExternalLink>
                  <span className={state === "error" ? "error-text" : "hint"}>{text}</span>
                  {project && onManage && (
                    <button className="link-btn" onClick={() => onManage(project.id)} aria-label={`${e.name}: open the endpoints of ${project.name}`}>
                      {project.name}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Panel.Body>
    </Panel>
  );
}
