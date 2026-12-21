import { useMemo, useState } from "react";
import { api, openExternal, useSnapshot, type Folder, type Severity } from "@/shared/api";
import { ago, plural } from "@/shared/lib/format";
import { folderLocation, repoUrl } from "@/shared/lib/folders";
import type { SheetTarget } from "@/shared/lib/links";
import { ChangesBar } from "@/features/changes";
import { IntelCard } from "@/features/intel";
import { RATED_SEVERITIES, SEVERITY_LABEL, SEVERITY_SHORT } from "@/shared/lib/severity";
import { EmptyState, Panel, SeverityChip, ToggleGroup, useAction } from "@/shared/ui";
import { AgentPromptPanel } from "./AgentPromptPanel";
import { BoardSheet } from "./BoardSheet";
import { ChainFindings } from "./ChainFindings";
import { DependencyRings } from "./DependencyRings";
import { DepthBars } from "./DepthBars";
import { SeverityCounters } from "./SeverityCounters";
import { ThreatGauge } from "./ThreatGauge";
import { ThreatHistory } from "./ThreatHistory";
import { useBoardView } from "../hooks/useBoardView";
import { useInventory } from "../hooks/useInventory";
import { useThreatHistory } from "../hooks/useThreatHistory";
import { litBy, type MapFilter } from "../model/exposureMap";
import { buildRings, byUrgency } from "../model/rings";

export interface ProjectPageProps {
  /** The project to show, or null to ask which one. */
  folder: Folder | null;
  /** Shows another project. */
  onScope: (folderId: string) => void;
  /** Goes back to the overview. */
  onBack: () => void;
  /** Opens the board, filtered to a severity when one is given. */
  onOpenBoard: (severity?: Severity) => void;
  /** Opens the project settings. */
  onSettings: () => void;
}

/**
 * One project in detail (DESIGN_SPEC.md §16.13): its findings and lockfiles on the left, its dependencies as rings in
 * the middle, each finding with the chain that pulls it in on the right, and below them its threat level over time,
 * a prompt that asks a coding agent to fix it, the packages by depth and the intel about them.
 */
export function ProjectPage({ folder, onScope, onBack, onOpenBoard, onSettings }: ProjectPageProps) {
  const snapshot = useSnapshot();
  const view = useBoardView(snapshot, folder);
  const inventory = useInventory();
  const levels = useThreatHistory(folder?.id ?? null);
  const run = useAction();
  const [filter, setFilter] = useState<MapFilter>("vulnerable");
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const installed = folder ? (inventory?.find((i) => i.folderId === folder.id)?.packages ?? null) : null;
  const open = useMemo(() => view.packages.filter((p) => p.tier !== "dismissed"), [view.packages]);
  const rings = useMemo(() => buildRings({ installed, rows: open, lit: litBy(filter, view.newKeys) }), [installed, open, filter, view.newKeys]);
  const findings = useMemo(() => [...rings.findings].sort(byUrgency), [rings]);

  if (!folder) {
    return (
      <div className="project">
        <EmptyState>
          <EmptyState.Title>Which project?</EmptyState.Title>
          <EmptyState.Text>Pick a project to see its dependencies and what pulls each vulnerable package in.</EmptyState.Text>
        </EmptyState>
        <div className="pj-pick" role="group" aria-label="Projects">
          {snapshot.folders.map((f) => (
            <button key={f.id} className="btn" onClick={() => onScope(f.id)}>
              {f.name}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const intel = view.intel.filter((i) => i.relevant).slice(0, 3);
  const worst = RATED_SEVERITIES.find((s) => open.some((p) => p.severity === s));
  const vulnerableIn = (lockfile: string) => open.filter((p) => p.installs.some((i) => i.lockfile === lockfile)).length;

  return (
    <div className="project">
      <header className="pj-head">
        <div className="pj-title">
          <nav aria-label="Breadcrumb" className="crumbs">
            <button className="link-btn" onClick={onBack}>
              Overview
            </button>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{folder.name}</span>
          </nav>
          <div className="pj-name">
            <h2>{folder.name}</h2>
            {worst && (
              <SeverityChip level={worst}>
                <span aria-hidden="true">{SEVERITY_SHORT[worst]}</span>
                <span className="sr">Worst open finding: {SEVERITY_LABEL[worst].toLowerCase()}</span>
              </SeverityChip>
            )}
          </div>
          <span className="meta">
            <span className="mono">{folderLocation(folder)}</span> · {plural(folder.lockfiles.length, "lockfile")} ·{" "}
            {plural(folder.packageCount, "installed package")}
            {folder.lastScan > 0 && ` · checked ${ago(folder.lastScan)}`}
          </span>
        </div>
        {folder.remote ? (
          <button className="btn" onClick={() => run(openExternal(repoUrl(folder.remote?.repo ?? folder.name)))}>
            Open on GitHub
          </button>
        ) : (
          <button className="btn" onClick={() => run(api.reveal(folder.id, ""))}>
            Show in Finder
          </button>
        )}
        <button className="btn" onClick={onSettings}>
          Project settings
        </button>
      </header>

      <div className="pj-left">
        <Panel>
          <Panel.Header>
            <Panel.Title>Threat level</Panel.Title>
          </Panel.Header>
          <Panel.Body className="padded">
            <ThreatGauge threat={view.threat} compact />
          </Panel.Body>
        </Panel>
        <Panel className="pj-findings">
          <Panel.Header>
            <Panel.Title>Open findings</Panel.Title>
            <span className="spacer" />
            <span className="meta">{plural(open.length, "package")}</span>
          </Panel.Header>
          <Panel.Body className="padded">
            <SeverityCounters counts={view.counts} selected={null} onSelect={(s) => onOpenBoard(s ?? undefined)} />
          </Panel.Body>
        </Panel>
        <Panel>
          <Panel.Header>
            <Panel.Title>Lockfiles</Panel.Title>
          </Panel.Header>
          <Panel.Body className="padded">
            <ul className="pj-lockfiles">
              {folder.lockfiles.map((l) => (
                <li key={l.path}>
                  <span className="mono">{l.path}</span>
                  <span className="meta">
                    {l.ecosystem} · {plural(l.packageCount, "package")}
                    {vulnerableIn(l.path) > 0 && ` · ${vulnerableIn(l.path)} vulnerable`}
                  </span>
                  {l.warning && <span className="pj-warning">{l.warning}</span>}
                </li>
              ))}
            </ul>
            {folder.uncovered.length > 0 && (
              <p className="hint">
                Not checked: <span className="mono">{folder.uncovered.join(", ")}</span>
              </p>
            )}
          </Panel.Body>
        </Panel>
        <Panel>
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

      <Panel className="pj-rings">
        <Panel.Header>
          <div className="stack tight">
            <Panel.Title>Dependency rings</Panel.Title>
            <span className="meta">
              Each ring is one depth: the packages {folder.name} declares, then what they pull in. A line traces how a vulnerable package gets in.
            </span>
          </div>
          <span className="spacer" />
          <ToggleGroup label="Light up" value={filter} onChange={setFilter}>
            <ToggleGroup.Item value="vulnerable">Vulnerable</ToggleGroup.Item>
            <ToggleGroup.Item value="act">Act now</ToggleGroup.Item>
            <ToggleGroup.Item value="new">New since seen</ToggleGroup.Item>
          </ToggleGroup>
        </Panel.Header>
        <Panel.Body className="rings-body">
          <DependencyRings name={folder.name} layout={rings} onOpen={(key) => setSheet({ kind: "package", key })} />
        </Panel.Body>
        <div className="map-foot">
          <span className="legend">
            <span className="key-dot" data-ring="direct" />
            Direct
          </span>
          <span className="legend">
            <span className="key-dot" data-ring="indirect" />
            Indirect and deep
          </span>
          <span className="legend">
            <span className="key-dot" data-ring="dev" />
            Development only
          </span>
          <span className="legend">
            <span className="key-dot" data-level="critical" />
            Vulnerable
          </span>
          <span className="spacer" />
          <span className="meta">Point at a ring to count it · select a finding to open it</span>
        </div>
      </Panel>

      <Panel className="pj-right">
        <Panel.Header>
          <Panel.Title>Findings in {folder.name}</Panel.Title>
          <span className="spacer" />
          <button className="link-btn" onClick={() => onOpenBoard()}>
            On the board
          </button>
        </Panel.Header>
        <Panel.Body className="padded">
          <ChainFindings project={folder.name} findings={findings} newKeys={view.newKeys} onOpen={(key) => setSheet({ kind: "package", key })} />
        </Panel.Body>
      </Panel>

      <div className="pj-bottom">
        <AgentPromptPanel folder={folder} />
        <Panel className="pj-history">
          <Panel.Header>
            <div className="stack tight">
              <Panel.Title>Threat level over time</Panel.Title>
              <span className="meta">How the level of {folder.name} changed from check to check</span>
            </div>
          </Panel.Header>
          <Panel.Body className="padded">
            <ThreatHistory project={folder.name} points={levels} />
          </Panel.Body>
        </Panel>
        <Panel>
          <Panel.Header>
            <Panel.Title>By depth</Panel.Title>
          </Panel.Header>
          <Panel.Body className="padded">
            <DepthBars counts={rings.counts} vulnerable={rings.vulnerable} />
          </Panel.Body>
        </Panel>
        <Panel>
          <Panel.Header>
            <Panel.Title>Intel about {folder.name}</Panel.Title>
          </Panel.Header>
          <Panel.Body>
            {intel.length === 0 ? (
              <EmptyState>
                <EmptyState.Text>No report concerns {folder.name} right now.</EmptyState.Text>
              </EmptyState>
            ) : (
              <div className="cards">
                {intel.map((item) => (
                  <IntelCard key={item.id} item={item} onOpen={() => setSheet({ kind: "intel", id: item.id })} />
                ))}
              </div>
            )}
          </Panel.Body>
        </Panel>
      </div>

      <BoardSheet
        target={sheet}
        intel={view.intel}
        changes={view.changes}
        onOpen={setSheet}
        onClose={(closed) => setSheet((current) => (current === closed ? null : current))}
      />
    </div>
  );
}
