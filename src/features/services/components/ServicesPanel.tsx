import { useSnapshot, type Service, type ServiceEvent } from "@/shared/api";
import { projectNames } from "@/shared/lib/folders";
import { dateTime, plural, short } from "@/shared/lib/format";
import { ExternalLink, Panel, StatusDot } from "@/shared/ui";
import { affectedParts, byStatus, currentStatus, describeService } from "../model/services";

export interface ServicesPanelProps {
  /** Opens the services section of Settings. */
  onManage?: () => void;
  className?: string;
}

/**
 * The overview's look at the services you rely on: those with a problem in full, with their open incidents, and the
 * working ones as a line of names. Hidden while none is watched.
 */
export function ServicesPanel({ onManage, className }: ServicesPanelProps) {
  const { watched } = useSnapshot().services;
  if (watched.length === 0) return null;
  const sorted = byStatus(watched);
  const working = sorted.filter((s) => currentStatus(s) === "ok");
  const others = sorted.filter((s) => currentStatus(s) !== "ok");
  return (
    <Panel className={className}>
      <Panel.Header>
        <div className="stack tight">
          <Panel.Title>Services</Panel.Title>
          <span className="meta">
            {working.length} of {plural(watched.length, "service")} operational
          </span>
        </div>
        <span className="spacer" />
        {onManage && (
          <button className="link-btn" onClick={onManage}>
            Manage
          </button>
        )}
      </Panel.Header>
      <Panel.Body className="padded stack">
        {others.length > 0 && (
          <ul className="service-list" aria-label="Services with a problem">
            {others.map((s) => (
              <TroubledService key={s.id} service={s} />
            ))}
          </ul>
        )}
        {working.length > 0 && (
          <ul className="service-chips" aria-label="Operational services">
            {working.map((s) => (
              <li key={s.id} className="status-text">
                <StatusDot state="ok" />
                <ExternalLink href={s.url}>{s.name}</ExternalLink>
              </li>
            ))}
          </ul>
        )}
      </Panel.Body>
    </Panel>
  );
}

/** A service that has a problem or can't be read: its state, the projects that rely on it, the parts affected, and what its page says about it. */
function TroubledService({ service }: { service: Service }) {
  const projects = projectNames(useSnapshot().folders, service.folderIds);
  const { state, text } = describeService(service);
  const parts = affectedParts(service);
  // An unreadable page may have resolved its incidents by now.
  const events = service.error ? [] : [...service.incidents, ...service.maintenance];
  return (
    <li>
      <div className="service-head">
        <StatusDot state={state} />
        <ExternalLink href={service.url}>{service.name}</ExternalLink>
        <span className={state === "error" ? "error-text" : "hint"}>{text}</span>
      </div>
      {projects && <p className="hint">Used by {projects}</p>}
      {!service.error && parts && <p className="hint">Affected: {parts}</p>}
      {events.slice(0, 3).map((e) => (
        <EventLine key={`${e.url}:${e.name}`} event={e} />
      ))}
      {events.length > 3 && <p className="hint">{events.length - 3} more on the status page</p>}
    </li>
  );
}

function EventLine({ event }: { event: ServiceEvent }) {
  return (
    <p className="service-event">
      <ExternalLink href={event.url}>{event.name}</ExternalLink>{" "}
      <span className="hint" title={event.started ? dateTime(event.started) : undefined}>
        {[event.phase, short(event.started)].filter(Boolean).join(" · ")}
      </span>
    </p>
  );
}
