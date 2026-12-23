import { useMemo, useRef, useState } from "react";
import { api, openExternal, useSnapshot, type Folder, type Severity } from "@/shared/api";
import { ago, plural } from "@/shared/lib/format";
import { folderLocation, repoUrl } from "@/shared/lib/folders";
import type { SheetTarget } from "@/shared/lib/links";
import { ChangesBar } from "@/features/changes";
import { AttackPaths } from "@/features/paths";
import { IntelCard } from "@/features/intel";
import { RATED_SEVERITIES, SEVERITY_LABEL, SEVERITY_SHORT } from "@/shared/lib/severity";
import { EmptyState, SeverityChip, ToggleGroup, useAction, useReducedMotion } from "@/shared/ui";
import { AgentPromptPanel } from "./AgentPromptPanel";
import { BoardSheet } from "./BoardSheet";
import { ChainFindings } from "./ChainFindings";
import { DependencyCloud } from "./DependencyCloud";
import { DependencyPaths } from "./DependencyPaths";
import { DepthBars } from "./DepthBars";
import { FindingsLine } from "./FindingsLine";
import { PostureReadout, ProjectPosture } from "@/features/posture";
import { ProjectStack, type ProjectSection } from "./ProjectStack";
import { ThreatReadout } from "./ThreatReadout";
import { useBoardView } from "../hooks/useBoardView";
import { useInventory } from "../hooks/useInventory";
import { useStoredChoice } from "../hooks/useStoredChoice";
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
  /** Opens the project settings, at one of its sections when one is given. */
  onSettings: (section?: ProjectSection) => void;
}

/** How the stage shows the dependencies: as a helix in 3D, or as the path to each finding. */
const VIEWS = ["helix", "paths"] as const;

/**
 * One project in detail (DESIGN_SPEC.md §16.13), on one surface like the situation room: its dependencies as a 3D
 * helix, or as the path to each finding, with the threat level and open findings drawn over them, each finding with the chain that pulls it in and the
 * intel about it down the right edge, its open findings over time as a line under them, then its lockfiles,
 * depth and changes, and a prompt that asks a coding agent to fix it, all divided only by hairlines.
 */
export function ProjectPage({ folder, onScope, onBack, onOpenBoard, onSettings }: ProjectPageProps) {
  const snapshot = useSnapshot();
  const view = useBoardView(snapshot, folder);
  const inventory = useInventory();
  const levels = useThreatHistory(folder?.id ?? null);
  const run = useAction();
  const [filter, setFilter] = useState<MapFilter>("vulnerable");
  const [stage, setStage] = useStoredChoice("project-stage", VIEWS);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const posture = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const installed = folder ? (inventory?.find((i) => i.folderId === folder.id)?.packages ?? null) : null;
  const open = useMemo(() => view.packages.filter((p) => p.tier !== "dismissed"), [view.packages]);
  const rings = useMemo(() => buildRings({ installed, rows: open, lit: litBy(filter, view.newKeys) }), [installed, open, filter, view.newKeys]);
  const findings = useMemo(() => [...rings.findings].sort(byUrgency), [rings]);

  if (!folder) {
    return (
      <div className="pj pj-empty">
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

  const intel = view.intel.filter((i) => i.relevant).slice(0, 6);
  const worst = RATED_SEVERITIES.find((s) => open.some((p) => p.severity === s));
  const vulnerableIn = (lockfile: string) => open.filter((p) => p.installs.some((i) => i.lockfile === lockfile)).length;

  return (
    <div className="pj">
      <div className="instrument pj-surface">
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
          <button className="btn" onClick={() => onSettings()}>
            Project settings
          </button>
        </header>

        <section className="pj-stage readout-stage" aria-label="Dependencies">
          <div className="hud">
            <ThreatReadout threat={view.threat} counts={view.counts} scope={folder.name} onSelect={(s) => onOpenBoard(s)} />
            <PostureReadout folderId={folder.id} onDetails={() => posture.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" })} />
            <div className="hud-tools">
              <ToggleGroup label="Light up" value={filter} onChange={setFilter}>
                <ToggleGroup.Item value="vulnerable">Vulnerable</ToggleGroup.Item>
                <ToggleGroup.Item value="act">Act now</ToggleGroup.Item>
                <ToggleGroup.Item value="new">New since seen</ToggleGroup.Item>
              </ToggleGroup>
            </div>
          </div>
          <div className="pj-view">
            <ToggleGroup label="Show dependencies as" value={stage} onChange={setStage}>
              <ToggleGroup.Item value="helix">Helix</ToggleGroup.Item>
              <ToggleGroup.Item value="paths">Paths</ToggleGroup.Item>
            </ToggleGroup>
          </div>
          <div className="pj-rings">
            {stage === "paths" ? (
              <DependencyPaths
                name={folder.name}
                layout={rings}
                findings={findings}
                newKeys={view.newKeys}
                onOpen={(key) => setSheet({ kind: "package", key })}
              />
            ) : (
              <DependencyCloud name={folder.name} layout={rings} onOpen={(key) => setSheet({ kind: "package", key })} />
            )}
          </div>
          <FindingsLine project={folder.name} points={levels} />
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
            {stage === "helix" && open.length > 0 && (
              <button className="link-btn" onClick={() => setStage("paths")}>
                See how they get in
              </button>
            )}
            <span className="spacer" />
            <span className="meta">
              {stage === "paths"
                ? "Each column is one depth · a line traces how a vulnerable package gets in · select one to open it"
                : "Each shell is one depth · drag to turn, scroll to zoom, select a finding to open it"}
            </span>
          </div>
        </section>

        <aside className="pj-side" aria-label={`Findings in ${folder.name}`}>
          <header className="inst-head">
            <h3 className="section-label">Findings in {folder.name}</h3>
            <span className="meta">{plural(open.length, "package")}</span>
            <span className="spacer" />
            <button className="link-btn" onClick={() => onOpenBoard()}>
              On the board
            </button>
          </header>
          <div className="stream">
            <div className="pj-findings">
              <ChainFindings project={folder.name} findings={findings} newKeys={view.newKeys} onOpen={(key) => setSheet({ kind: "package", key })} />
            </div>
            <div className="stream-band" role="group" aria-label={`Intel about ${folder.name}`}>
              <h3 className="section-label">Intel about {folder.name}</h3>
              {intel.length === 0 ? (
                <p className="hint stream-quiet">No report concerns {folder.name} right now.</p>
              ) : (
                intel.map((item) => <IntelCard key={item.id} item={item} onOpen={() => setSheet({ kind: "intel", id: item.id })} />)
              )}
            </div>
          </div>
        </aside>

        <div className="pj-strip">
          <section aria-label="Lockfiles">
            <h3 className="section-label">Lockfiles</h3>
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
          </section>
          <section aria-label="By depth">
            <h3 className="section-label">By depth</h3>
            <DepthBars counts={rings.counts} vulnerable={rings.vulnerable} />
          </section>
          <section aria-label="Since you last looked">
            <h3 className="section-label">Since you last looked</h3>
            {view.changes.since ? (
              <ChangesBar changes={view.changes} onOpen={() => setSheet({ kind: "changes" })} />
            ) : (
              <p className="hint">Changes are compared from the first time you mark the board as seen.</p>
            )}
          </section>
        </div>

        <ProjectStack folder={folder} onManage={onSettings} />

        <div className="pj-band pj-attack">
          <AttackPaths folderId={folder.id} onOpen={setSheet} />
        </div>

        <div className="pj-band pj-posture" ref={posture}>
          <ProjectPosture folderId={folder.id} name={folder.name} />
        </div>

        <div className="pj-band pj-agent">
          <AgentPromptPanel folder={folder} />
        </div>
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
