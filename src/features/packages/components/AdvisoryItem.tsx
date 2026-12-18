import type { Finding } from "@/shared/api";
import { day } from "@/shared/lib/format";
import { DismissSelect, ExternalLink, FileLinks } from "@/shared/ui";
import { advisoryFacts, DISMISS_REASONS, reachText } from "../model/packages";

export interface AdvisoryItemProps {
  advisory: Finding;
  /** Project the call sites are revealed in. */
  folderId: string;
  onDismiss: (reason: string, reviewDays: number) => void;
  onRestore: () => void;
}

/** One advisory of a package, with its facts and a way to dismiss or restore it. */
export function AdvisoryItem({ advisory: a, folderId, onDismiss, onRestore }: AdvisoryItemProps) {
  const reach = reachText(a.reach);
  return (
    <li>
      <span>
        <ExternalLink href={`https://osv.dev/vulnerability/${a.id}`} className="mono">
          {a.cve ?? a.id}
        </ExternalLink>{" "}
        {a.summary}
      </span>
      {a.kev && (
        <span className="kev">
          Exploited in attacks, listed by CISA on {a.kev.added}
          {a.kev.ransomware && ". Used in ransomware campaigns"}
        </span>
      )}
      <span className="meta">{advisoryFacts(a)}</span>
      {a.reach && (
        <span className={a.reach.calls.length ? "reach called" : "reach"}>
          {reach}
          {a.reach.calls.length > 0 && <FileLinks folderId={folderId} files={a.reach.calls.map((c) => ({ path: c.path, line: c.line }))} limit={5} />}
        </span>
      )}
      {a.reopened && <span className="reopened">Dismissed before, open again: {a.reopened}.</span>}
      {a.dismissed ? (
        <span className="meta">
          {a.dismissed}.{a.review ? ` Look again by ${day(a.review)}.` : ""}{" "}
          <button className="link-btn" onClick={onRestore}>
            Restore
          </button>
        </span>
      ) : (
        <DismissSelect label="Dismiss" subject={a.cve ?? a.id} reasons={DISMISS_REASONS} onDismiss={onDismiss} />
      )}
    </li>
  );
}
