import { useState } from "react";
import { useSnapshot, type Folder, type Severity } from "@/shared/api";
import { parseSummaryLink, type SheetTarget } from "@/shared/lib/links";
import { ChangesBar } from "@/features/changes";
import { IntelPanel } from "@/features/intel";
import { DailySummary } from "@/features/summary";
import { BoardSheet } from "./BoardSheet";
import { CoverageBanner } from "./CoverageBanner";
import { ExposurePanel } from "./ExposurePanel";
import { SeverityCounters } from "./SeverityCounters";
import { ThreatGauge } from "./ThreatGauge";
import { TopAction } from "./TopAction";
import { useBoardView } from "../hooks/useBoardView";

export interface BoardProps {
  /** The project in view, or null for all projects. */
  folder: Folder | null;
  /** The intel search is kept by the app, so it survives switching projects. */
  intelQuery: string;
  onIntelQuery: (query: string) => void;
  /** A severity to filter the table to when the board opens, as from the overview's counters. */
  initialSeverity?: Severity | null;
  /** Opens the briefings screen. */
  onOpenBriefings?: () => void;
}

/** The main screen (DESIGN_SPEC.md "Board"): threat level, counters, top action, summary, exposure and live intel. */
export function Board({ folder, intelQuery, onIntelQuery, initialSeverity = null, onOpenBriefings }: BoardProps) {
  const snapshot = useSnapshot();
  const view = useBoardView(snapshot, folder);
  const [severity, setSeverity] = useState<Severity | null>(initialSeverity);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const openPackage = (key: string) => setSheet({ kind: "package", key });

  return (
    <div className="board">
      {folder && <CoverageBanner folder={folder} />}
      <section className="summary" aria-label="Summary">
        <ThreatGauge threat={view.threat} compact />
        <SeverityCounters counts={view.counts} selected={severity} onSelect={setSeverity} />
        <TopAction row={view.top} checked={view.checked} waiting={view.waiting} onOpen={openPackage} />
      </section>

      <DailySummary onOpen={(link) => setSheet(parseSummaryLink(link))} onBriefings={onOpenBriefings} />
      <ChangesBar changes={view.changes} onOpen={() => setSheet({ kind: "changes" })} />

      <div className="columns">
        <ExposurePanel
          packages={view.packages}
          risks={view.risks}
          images={view.images}
          severity={severity}
          onClearSeverity={() => setSeverity(null)}
          showFolder={!folder}
          checked={view.checked}
          newKeys={view.newKeys}
          selectedKey={sheet?.kind === "package" ? sheet.key : null}
          onOpenPackage={openPackage}
          onOpenRisk={(key) => setSheet({ kind: "risk", key })}
          onOpenImage={(key) => setSheet({ kind: "image", key })}
        />
        <IntelPanel items={view.intel} query={intelQuery} onQuery={onIntelQuery} onOpen={(id) => setSheet({ kind: "intel", id })} />
      </div>

      <BoardSheet
        target={sheet}
        intel={view.intel}
        changes={view.changes}
        onOpen={setSheet}
        // A sheet that closes after another one replaced it must leave the new one open.
        onClose={(closed) => setSheet((current) => (current === closed ? null : current))}
      />
    </div>
  );
}
