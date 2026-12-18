import { useState } from "react";
import { BAND_LABEL, BANDS, type Band } from "@/shared/lib/urgency";
import { EmptyState, Panel, ToggleGroup, useArrivals } from "@/shared/ui";
import { filterIntel, type IntelItem } from "../model/intel";
import { IntelCard } from "./IntelCard";

/** The quiet FYI band is long; it is cut so the list stays fast. */
const BAND_LIMIT: Record<Band, number> = { act: 200, today: 200, week: 200, fyi: 60 };

export interface IntelPanelProps {
  items: IntelItem[];
  query: string;
  onQuery: (query: string) => void;
  onOpen: (id: string) => void;
}

/** "Live intel": advisories and news, grouped by urgency for the projects in view. */
export function IntelPanel({ items, query, onQuery, onOpen }: IntelPanelProps) {
  const [show, setShow] = useState<"relevant" | "all">("relevant");
  const stream = filterIntel(items, show === "relevant", query);
  const arrived = useArrivals(stream.map((i) => i.id));
  return (
    <Panel className="intel">
      <Panel.Header>
        <Panel.Title>Live intel</Panel.Title>
        <span className="spacer" />
        <ToggleGroup label="Show" value={show} onChange={setShow}>
          <ToggleGroup.Item value="relevant">Relevant</ToggleGroup.Item>
          <ToggleGroup.Item value="all">All</ToggleGroup.Item>
        </ToggleGroup>
      </Panel.Header>
      <Panel.Header sub>
        <input
          type="search"
          className="intel-search"
          placeholder="Search reports, CVEs, providers"
          aria-label="Search reports"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      </Panel.Header>
      <Panel.Body>
        {stream.length === 0 ? (
          <EmptyState>
            <EmptyState.Text>
              {items.length === 0 ? "No reports yet. They appear after the first check of your sources." : "No relevant reports right now."}
            </EmptyState.Text>
            {show === "relevant" && items.length > 0 && (
              <button className="link-btn" onClick={() => setShow("all")}>
                Show all {items.length}
              </button>
            )}
          </EmptyState>
        ) : (
          <div className="cards">
            {BANDS.map((band) => {
              const inBand = stream.filter((i) => i.band === band);
              if (!inBand.length) return null;
              return (
                <div key={band} className="stack tight" role="group" aria-label={BAND_LABEL[band]}>
                  <div className="section-label band-label">
                    {BAND_LABEL[band]} · {inBand.length}
                  </div>
                  {inBand.slice(0, BAND_LIMIT[band]).map((i) => (
                    <IntelCard key={i.id} item={i} fresh={arrived.has(i.id)} onOpen={() => onOpen(i.id)} />
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </Panel.Body>
    </Panel>
  );
}
