import { useState } from "react";
import { useSnapshot, type Folder, type Severity } from "@/shared/api";
import { parseSummaryLink, type SheetTarget } from "@/shared/lib/links";
import { ChangesBar } from "@/features/changes";
import { IntelCard } from "@/features/intel";
import { DailySummary } from "@/features/summary";
import { EmptyState, Panel, useArrivals } from "@/shared/ui";
import { ActNowPanel } from "./ActNowPanel";
import { BoardSheet } from "./BoardSheet";
import { ExposureSphere } from "./ExposureSphere";
import { IntelVolume } from "./IntelVolume";
import { SeverityCounters } from "./SeverityCounters";
import { ThreatGauge } from "./ThreatGauge";
import { useBoardView } from "../hooks/useBoardView";
import { actNow } from "../model/actNow";

export interface OverviewProps {
  /** The project in view, or null for all projects. */
  folder: Folder | null;
  /** A check is running. */
  busy: boolean;
  onScope: (folderId: string) => void;
  /** Opens the board, filtered to a severity when one is given. */
  onOpenBoard: (severity?: Severity) => void;
}

/**
 * The start screen of v2 (DESIGN_SPEC.md §16.4): threat level and open findings on the left, the exposure sphere in
 * the middle, the daily summary and top intel on the right, and what to act on below.
 */
export function Overview({ folder, busy, onScope, onOpenBoard }: OverviewProps) {
  const snapshot = useSnapshot();
  const view = useBoardView(snapshot, folder);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const open = view.packages.filter((p) => p.tier !== "dismissed");
  const urgent = actNow(view.packages);
  const callouts = urgent.filter((r) => r.tier === "act" || r.severity === "critical").slice(0, 2);
  const top = view.intel.filter((i) => i.relevant && i.band !== "fyi").slice(0, 3);
  const arrived = useArrivals(top.map((i) => i.id));

  return (
    <div className="overview">
      <div className="ov-left">
        <Panel className="ov-threat">
          <Panel.Header>
            <Panel.Title>Threat level</Panel.Title>
            <span className="spacer" />
            <span className="meta">{folder ? folder.name : "all projects"}</span>
          </Panel.Header>
          <Panel.Body className="padded">
            <ThreatGauge threat={view.threat} />
          </Panel.Body>
        </Panel>
        <Panel className="ov-findings">
          <Panel.Header>
            <Panel.Title>Open findings</Panel.Title>
            <span className="spacer" />
            <span className="meta">{open.length} packages</span>
          </Panel.Header>
          <Panel.Body className="padded">
            <SeverityCounters counts={view.counts} selected={null} onSelect={(s) => onOpenBoard(s ?? undefined)} />
          </Panel.Body>
        </Panel>
        <Panel className="ov-changes">
          <Panel.Header>
            <Panel.Title>Since you last looked</Panel.Title>
          </Panel.Header>
          <Panel.Body className="padded">
            {view.changes.since ? <ChangesBar changes={view.changes} onOpen={() => setSheet({ kind: "changes" })} /> : <p className="hint">Changes are compared from the first time you mark the board as seen.</p>}
          </Panel.Body>
        </Panel>
      </div>

      <Panel className="ov-sphere">
        <Panel.Header>
          <div className="stack tight">
            <Panel.Title>Exposure sphere</Panel.Title>
            <span className="meta">Every dot is an installed package. Each project is a continent.</span>
          </div>
        </Panel.Header>
        <Panel.Body className="sphere-body">
          <ExposureSphere scope={folder?.id ?? null} busy={busy} callouts={callouts} onOpen={(key) => setSheet({ kind: "package", key })} onScope={onScope} />
        </Panel.Body>
      </Panel>

      <div className="ov-right">
        <DailySummary onOpen={(link) => setSheet(parseSummaryLink(link))} />
        <Panel className="ov-intel">
          <Panel.Header>
            <Panel.Title>Live intel</Panel.Title>
            <span className="spacer" />
            <button className="link-btn" onClick={() => onOpenBoard()}>
              Open stream
            </button>
          </Panel.Header>
          <Panel.Body>
            {top.length === 0 ? (
              <EmptyState>
                <EmptyState.Text>No report concerns your code right now.</EmptyState.Text>
              </EmptyState>
            ) : (
              <div className="cards">
                {top.map((item) => (
                  <IntelCard key={item.id} item={item} fresh={arrived.has(item.id)} onOpen={() => setSheet({ kind: "intel", id: item.id })} />
                ))}
              </div>
            )}
          </Panel.Body>
        </Panel>
      </div>

      <div className="ov-bottom">
        <ActNowPanel rows={urgent} total={open.length} newKeys={view.newKeys} onOpen={(key) => setSheet({ kind: "package", key })} onShowAll={() => onOpenBoard()} />
        <IntelVolume items={view.intel} />
      </div>

      <BoardSheet target={sheet} intel={view.intel} changes={view.changes} onOpen={setSheet} onClose={(closed) => setSheet((current) => (current === closed ? null : current))} />
    </div>
  );
}
