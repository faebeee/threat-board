import type { Briefing, BriefingItem } from "@/shared/api";
import { ExternalLink, Icon, Panel, SeverityChip } from "@/shared/ui";
import { ago } from "@/shared/lib/format";
import { briefingDay, periodLabel } from "../model/briefings";

export interface BriefingViewProps {
  briefing: Briefing;
  /** Opens a finding from the board; called only for links that `canOpen` accepts. */
  onOpen: (link: string) => void;
  /** Whether the board still has what a link points at. */
  canOpen: (link: string) => boolean;
}

const CHIP: Partial<Record<BriefingItem["level"], string>> = { critical: "Critical", high: "High", moderate: "Moderate", low: "Low" };

/** One briefing: the model's narrative when there is one (in violet, DESIGN_SPEC.md), then what happened, section by section. */
export function BriefingView({ briefing: b, onOpen, canOpen }: BriefingViewProps) {
  return (
    <Panel className="briefing">
      <Panel.Header>
        <Panel.Title>{briefingDay(b)}</Panel.Title>
        <span className="hint">{periodLabel(b.from, b.to)}</span>
      </Panel.Header>
      <Panel.Body className="padded stack">
        <p className="briefing-headline">{b.headline}</p>
        {b.points.length > 0 && (
          <div className="briefing-narrative">
            <span className="section-label">Written on this computer by {b.model}</span>
            <ul>
              {b.points.map((p, i) => (
                <li key={i}>{p.text}</li>
              ))}
            </ul>
          </div>
        )}
        {b.sections.length === 0 && <p className="hint">Nothing happened in these 24 hours.</p>}
        {b.sections.map((s) => (
          <section key={s.kind} className="briefing-section" aria-label={s.title}>
            <h3 className="section-label">
              {s.title} <span className="count">{s.items.length + s.more}</span>
            </h3>
            <ul>
              {s.items.map((item, i) => (
                <li key={i} className="briefing-item">
                  {CHIP[item.level] ? (
                    <SeverityChip level={item.level}>{CHIP[item.level]}</SeverityChip>
                  ) : item.level === "good" ? (
                    <Icon name="check" size={14} color="var(--accent)" />
                  ) : (
                    <span className="briefing-dot" />
                  )}
                  <div className="briefing-item-text">
                    <span>
                      {item.url ? <ExternalLink href={item.url}>{item.text}</ExternalLink> : <strong>{item.text}</strong>}
                      {item.project && <span className="hint"> · {item.project}</span>}
                    </span>
                    {item.detail && <span className="hint">{item.detail}</span>}
                  </div>
                  {!item.url && canOpen(item.link) && (
                    <button className="link-btn" onClick={() => onOpen(item.link)} aria-label={`Open ${item.text}`}>
                      Open
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {s.more > 0 && <p className="hint">and {s.more} more</p>}
          </section>
        ))}
        <p className="hint">Written {ago(b.written)}.</p>
      </Panel.Body>
    </Panel>
  );
}
