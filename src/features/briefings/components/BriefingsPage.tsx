import { useState } from "react";
import { api, useSnapshot } from "@/shared/api";
import { EmptyState, Icon, useAction } from "@/shared/ui";
import { parseSummaryLink, type SheetTarget } from "@/shared/lib/links";
import { PackageSheet } from "@/features/packages";
import { RiskSheet } from "@/features/risks";
import { timeOfDay } from "@/shared/lib/time";
import { useBriefing } from "../hooks/useBriefing";
import { useBriefings } from "../hooks/useBriefings";
import { BriefingList } from "./BriefingList";
import { BriefingView } from "./BriefingView";

/**
 * The briefings screen: what happened in the 24 hours up to the set time of day (06:00 unless changed in Settings),
 * one briefing a day, kept so they can be read and searched later.
 */
export function BriefingsPage() {
  const { packages, risks, settings, writingSummary: busy, summaryError: error } = useSnapshot();
  const run = useAction();
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const list = useBriefings(query);
  const selected = list?.some((b) => b.id === chosen) ? chosen : (list?.[0]?.id ?? null);
  const briefing = useBriefing(selected);

  const canOpen = (link: string) => {
    const t = parseSummaryLink(link);
    if (t?.kind === "package") return packages.some((p) => p.key === t.key);
    if (t?.kind === "risk") return risks.some((r) => r.key === t.key);
    return false;
  };
  const row = sheet?.kind === "package" ? packages.find((p) => p.key === sheet.key) : undefined;
  const risk = sheet?.kind === "risk" ? risks.find((r) => r.key === sheet.key) : undefined;
  const time = timeOfDay(settings.briefingMinute);

  return (
    <div className="board briefings">
      <div className="briefings-head">
        <p className="hint">
          Each briefing covers 24 hours up to {time}, and is written once your projects were checked after {time}. Change the time in Settings.
        </p>
        <span className="spacer" />
        {busy && (
          <span className="hint" role="status">
            Writing…
          </span>
        )}
        <button className="btn small" onClick={() => run(api.writeSummary())} disabled={busy}>
          <Icon name="refresh" size={12} /> Write the latest again
        </button>
      </div>
      {error && !busy && <p className="error-text">The model could not word the briefing, so the app's own wording is shown. {error}.</p>}
      <div className="briefings-layout">
        <BriefingList list={list} query={query} onQuery={setQuery} selected={selected} onSelect={setChosen} />
        {briefing ? (
          <BriefingView briefing={briefing} canOpen={canOpen} onOpen={(link) => setSheet(parseSummaryLink(link))} />
        ) : (
          list?.length === 0 &&
          !query.trim() && (
            <EmptyState>
              <EmptyState.Title>No briefing yet</EmptyState.Title>
              <EmptyState.Text>The first one is written after {time}, once your projects were checked. Or write it now.</EmptyState.Text>
            </EmptyState>
          )
        )}
      </div>
      {row && <PackageSheet row={row} onClose={() => setSheet(null)} />}
      {risk && <RiskSheet risk={risk} onClose={() => setSheet(null)} />}
    </div>
  );
}
