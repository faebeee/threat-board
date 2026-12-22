import { useSnapshot } from "@/shared/api";
import { short } from "@/shared/lib/format";
import { servicesHealth } from "@/features/services";
import { StatusDot } from "@/shared/ui";
import { sourceHealth } from "../model/status";
import { UpdateNotice } from "./UpdateNotice";

export interface StatusBarProps {
  /** Opens the source settings. */
  onOpenSources: () => void;
  /** Opens the service settings. */
  onOpenServices: () => void;
}

/** The bottom bar: how each kind of source and the watched services are doing. Each entry opens its settings. */
export function StatusBar({ onOpenSources, onOpenServices }: StatusBarProps) {
  const snapshot = useSnapshot();
  const health = sourceHealth(snapshot);
  const services = servicesHealth(snapshot.services.watched);
  return (
    <footer className="statusbar" aria-label="Source status">
      <button onClick={onOpenSources} title="GitHub advisories, CISA exploited list, OSV">
        <StatusDot state={health.advisories} />
        Advisories {snapshot.lastCheck ? short(snapshot.lastCheck) : "not loaded"}
      </button>
      <button onClick={onOpenSources}>
        <StatusDot state={health.feeds.state} />
        News &amp; Mastodon {health.feeds.text}
      </button>
      <button onClick={onOpenSources}>
        <StatusDot state={health.x.state} />
        {health.x.text}
      </button>
      {services && (
        <button onClick={onOpenServices} title="Status pages of the services you watch">
          <StatusDot state={services.state} />
          {services.text}
        </button>
      )}
      <UpdateNotice />
    </footer>
  );
}
