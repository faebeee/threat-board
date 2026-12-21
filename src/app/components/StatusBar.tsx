import { useSnapshot } from "@/shared/api";
import { short } from "@/shared/lib/format";
import { StatusDot } from "@/shared/ui";
import { sourceHealth } from "../model/status";
import { UpdateNotice } from "./UpdateNotice";

/** The bottom bar: how each kind of source is doing. Each entry opens the source settings. */
export function StatusBar({ onOpenSources }: { onOpenSources: () => void }) {
  const snapshot = useSnapshot();
  const health = sourceHealth(snapshot);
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
      <UpdateNotice />
    </footer>
  );
}
