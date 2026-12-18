import { useId } from "react";
import { api, useSnapshot } from "@/shared/api";
import { Icon, Panel, useAction } from "@/shared/ui";
import { ago } from "@/shared/lib/format";
import { isOpenableLink } from "@/shared/lib/links";
import { timeOfDay } from "@/shared/lib/time";
import { useStoredToggle } from "../hooks/useStoredToggle";

export interface DailySummaryProps {
  /** Opens what a point links to, such as `package:<key>` (see `parseSummaryLink`). */
  onOpen: (link: string) => void;
  /** Opens the screen with every briefing kept. */
  onBriefings?: () => void;
}

/**
 * The daily briefing, written by Apple Intelligence or a local Ollama model (DESIGN_SPEC.md: violet marks text written by a model).
 * Whether it is expanded is remembered between launches.
 */
export function DailySummary({ onOpen, onBriefings }: DailySummaryProps) {
  const { summary: s, writingSummary: busy, summaryError: error, settings } = useSnapshot();
  const [open, toggle] = useStoredToggle("summary", true);
  const run = useAction();
  const bodyId = useId();
  if (settings.summaryProvider === "off") return null;
  const title = s?.headline || s?.points[0]?.text;
  return (
    <Panel className="daily">
      <div className="daily-head">
        <Panel.Title className="section-label">Daily summary</Panel.Title>
        {s && !busy && (
          <span className="hint">
            {s.model ? `Written on this computer by ${s.model}` : "Written by the app"}, {ago(s.at)}
          </span>
        )}
        {busy && (
          <span className="hint" role="status">
            Writing on this computer. A large model can take a few minutes…
          </span>
        )}
        <span className="spacer" />
        <button className="btn small ghost" onClick={() => run(api.writeSummary())} disabled={busy}>
          <Icon name="refresh" size={12} /> {s ? "Write again" : "Write now"}
        </button>
        {s && onBriefings && (
          <button className="btn small ghost" onClick={onBriefings}>
            Open the briefing
          </button>
        )}
        {s && (
          <button className="btn small ghost" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
            {open ? "Hide" : "Show"}
          </button>
        )}
      </div>
      {error && !busy && <p className="error-text">The summary could not be written. {error}.</p>}
      {!s && !busy && !error && (
        <p className="hint">
          The first one covers the 24 hours up to {timeOfDay(settings.briefingMinute)}, and is written once your projects were checked after that.
        </p>
      )}
      {s && !open && <p className="clip">{title}</p>}
      {s && open && (
        <div id={bodyId} className="daily-body">
          {s.headline && <p className="headline">{s.headline}</p>}
          {s.points.length > 0 && (
            <ul>
              {s.points.map((p) => (
                <li key={p.link}>
                  <span>{p.text}</span>
                  {isOpenableLink(p.link) && (
                    <button className="link-btn" onClick={() => onOpen(p.link)} aria-label={`Open: ${p.text}`}>
                      Open
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}
