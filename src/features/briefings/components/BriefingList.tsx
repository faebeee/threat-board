import type { BriefingMeta } from "@/shared/api";
import { Panel } from "@/shared/ui";
import { briefingDay, byMonth, countsLine } from "../model/briefings";

export interface BriefingListProps {
  /** Null while the list loads. */
  list: BriefingMeta[] | null;
  query: string;
  onQuery: (query: string) => void;
  selected: string | null;
  onSelect: (id: string) => void;
}

/** The kept briefings, newest first and grouped by month, with a search over everything they say. */
export function BriefingList({ list, query, onQuery, selected, onSelect }: BriefingListProps) {
  const months = byMonth(list ?? []);
  return (
    <Panel className="briefing-list">
      <Panel.Header>
        <Panel.Title>Briefings</Panel.Title>
      </Panel.Header>
      <Panel.Body className="padded stack tight">
        <input
          type="search"
          aria-label="Search briefings"
          placeholder="Search: a package, project or CVE"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
        {list && list.length === 0 && <p className="hint">{query.trim() ? "No briefing mentions that." : "None kept yet."}</p>}
        {months.map((m) => (
          <section key={m.label} className="briefing-month" aria-label={m.label}>
            <h3 className="section-label">{m.label}</h3>
            <ul>
              {m.briefings.map((b) => (
                <li key={b.id}>
                  <button className="briefing-pick" aria-current={b.id === selected ? "true" : undefined} onClick={() => onSelect(b.id)}>
                    <strong>{briefingDay(b)}</strong>
                    <span className="clip">{b.headline}</span>
                    <span className="hint">{countsLine(b.counts)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </Panel.Body>
    </Panel>
  );
}
