import { useState } from "react";
import { useSnapshot, type Severity } from "@/shared/api";
import { parseSummaryLink, type SheetTarget } from "@/shared/lib/links";
import { ChangesBar } from "@/features/changes";
import { IntelCard } from "@/features/intel";
import { DailySummary } from "@/features/summary";
import { EmptyState, Panel, ToggleGroup, useArrivals } from "@/shared/ui";
import { ActNowPanel } from "./ActNowPanel";
import { BoardSheet } from "./BoardSheet";
import { ExposureMap } from "./ExposureMap";
import { FlatMap } from "./FlatMap";
import { ProjectsView } from "./ProjectsView";
import { IntelVolume } from "./IntelVolume";
import { SeverityCounters } from "./SeverityCounters";
import { ThreatGauge } from "./ThreatGauge";
import { ThreatTrend } from "./ThreatTrend";
import { PosturePanel } from "@/features/posture";
import { useBoardView } from "../hooks/useBoardView";
import { useStoredChoice } from "../hooks/useStoredChoice";
import { actNow, mapCallouts } from "../model/actNow";
import type { MapFilter } from "../model/exposureMap";

export interface OverviewProps {
  /** A check is running. */
  busy: boolean;
  /** Opens the board, filtered to a severity when one is given. */
  onOpenBoard: (severity?: Severity) => void;
  /** Opens the briefings screen. */
  onOpenBriefings?: () => void;
  /** Opens a project's detail screen. */
  onOpenProject?: (folderId: string) => void;
  /** Links another project. */
  onAddProject?: () => void;
  /** Opens the software section of a project's settings. */
  onManageSoftware?: (folderId: string) => void;
  /** Opens the services section of Settings. */
  onManageServices?: () => void;
  /** Opens the endpoints section of a project's settings. */
  onManageEndpoints?: (folderId: string) => void;
}

const MODES = ["projects", "map"] as const;
const LAYOUTS = ["globe", "flat"] as const;

/**
 * The start screen of v2 (DESIGN_SPEC.md §16.4), in one of two modes remembered between restarts. Projects: the
 * situation in one band and a card per project with what to do next. Map: threat level and open findings on the
 * left, the exposure map in the middle, the daily summary and top intel on the right, and what to act on below.
 */
export function Overview({
  busy,
  onOpenBoard,
  onOpenBriefings,
  onOpenProject,
  onAddProject,
  onManageSoftware,
  onManageServices,
  onManageEndpoints,
}: OverviewProps) {
  const snapshot = useSnapshot();
  // The overview always shows every project.
  const view = useBoardView(snapshot, null);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  // Choosing a project on the map only brings the map to it; the rest of the overview stays on all projects.
  const [mapFocus, setMapFocus] = useState<string | null>(null);
  const focused = snapshot.folders.find((f) => f.id === mapFocus) ?? null;
  const [mapFilter, setMapFilter] = useState<MapFilter>("vulnerable");
  const [layout, setLayout] = useStoredChoice("map-layout", LAYOUTS);
  const [mode, setMode] = useStoredChoice("overview-mode", MODES);
  const open = view.packages.filter((p) => p.tier !== "dismissed");
  const urgent = actNow(view.packages);
  const callouts = mapCallouts(view.packages);
  const top = view.intel.filter((i) => i.relevant && i.band !== "fyi").slice(0, 3);
  const arrived = useArrivals(top.map((i) => i.id));

  const switcher = (
    <ToggleGroup label="Overview" value={mode} onChange={setMode}>
      <ToggleGroup.Item value="projects">Projects</ToggleGroup.Item>
      <ToggleGroup.Item value="map">Map</ToggleGroup.Item>
    </ToggleGroup>
  );
  const sheetPanel = (
    <BoardSheet
      target={sheet}
      intel={view.intel}
      changes={view.changes}
      onOpen={setSheet}
      onClose={(closed) => setSheet((current) => (current === closed ? null : current))}
    />
  );

  if (mode === "projects") {
    return (
      <>
        <ProjectsView
          view={view}
          switcher={switcher}
          onSheet={setSheet}
          onOpenBoard={onOpenBoard}
          onOpenBriefings={onOpenBriefings}
          onOpenProject={onOpenProject}
          onAddProject={onAddProject}
          onManageSoftware={onManageSoftware}
          onManageServices={onManageServices}
          onManageEndpoints={onManageEndpoints}
        />
        {sheetPanel}
      </>
    );
  }

  return (
    <div className="overview" data-mode="map">
      <div className="ov-left">
        <Panel className="ov-threat">
          <Panel.Header>
            <Panel.Title>Threat level</Panel.Title>
            <span className="spacer" />
            <span className="meta">all projects</span>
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
            {view.changes.since ? (
              <ChangesBar changes={view.changes} onOpen={() => setSheet({ kind: "changes" })} />
            ) : (
              <p className="hint">Changes are compared from the first time you mark the board as seen.</p>
            )}
          </Panel.Body>
        </Panel>
      </div>

      <Panel className="ov-map">
        <Panel.Header>
          <div className="stack tight">
            <Panel.Title>Exposure map</Panel.Title>
            <span className="meta">Your projects in the middle. Every dot is an installed package; the farther out, the deeper the dependency.</span>
          </div>
          <span className="spacer" />
          {focused && onOpenProject && (
            <button className="btn small" onClick={() => onOpenProject(focused.id)}>
              Open {focused.name}
            </button>
          )}
          {switcher}
          <ToggleGroup label="Map layout" value={layout} onChange={setLayout}>
            <ToggleGroup.Item value="globe">Globe</ToggleGroup.Item>
            <ToggleGroup.Item value="flat">Flat</ToggleGroup.Item>
          </ToggleGroup>
          <ToggleGroup label="Light up" value={mapFilter} onChange={setMapFilter}>
            <ToggleGroup.Item value="vulnerable">Vulnerable</ToggleGroup.Item>
            <ToggleGroup.Item value="act">Act now</ToggleGroup.Item>
            <ToggleGroup.Item value="new">New since seen</ToggleGroup.Item>
          </ToggleGroup>
        </Panel.Header>
        <Panel.Body className="map-body">
          {layout === "flat" ? (
            <FlatMap
              scope={focused?.id ?? null}
              filter={mapFilter}
              newKeys={view.newKeys}
              onOpen={(key) => setSheet({ kind: "package", key })}
              onScope={setMapFocus}
            />
          ) : (
            <ExposureMap
              scope={focused?.id ?? null}
              busy={busy}
              callouts={callouts}
              filter={mapFilter}
              newKeys={view.newKeys}
              onOpen={(key) => setSheet({ kind: "package", key })}
              onScope={setMapFocus}
            />
          )}
        </Panel.Body>
      </Panel>

      <div className="ov-right">
        <DailySummary onOpen={(link) => setSheet(parseSummaryLink(link))} onBriefings={onOpenBriefings} />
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
        <ActNowPanel
          rows={urgent}
          total={open.length}
          newKeys={view.newKeys}
          onOpen={(key) => setSheet({ kind: "package", key })}
          onShowAll={() => onOpenBoard()}
        />
        <IntelVolume items={view.intel} />
      </div>
      <ThreatTrend className="ov-trend" />
      <PosturePanel className="ov-posture" />

      {sheetPanel}
    </div>
  );
}
