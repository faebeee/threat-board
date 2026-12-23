import { useMemo, useState, type ReactNode } from "react";
import { useSnapshot, type Severity } from "@/shared/api";
import { parseSummaryLink, type SheetTarget } from "@/shared/lib/links";
import { plural } from "@/shared/lib/format";
import { ChangesBar } from "@/features/changes";
import { EndpointsPanel } from "@/features/endpoints";
import { IntelCard } from "@/features/intel";
import { AttackPaths } from "@/features/paths";
import { ServicesPanel } from "@/features/services";
import { SoftwarePanel } from "@/features/software";
import { DailySummary } from "@/features/summary";
import { EmptyState, Icon, Panel, ToggleGroup } from "@/shared/ui";
import { ProjectCard } from "./ProjectCard";
import { SeverityCounters } from "./SeverityCounters";
import { SharedFixes } from "./SharedFixes";
import { ThreatGauge } from "./ThreatGauge";
import type { useBoardView } from "../hooks/useBoardView";
import { useInventory } from "../hooks/useInventory";
import { useTrends } from "../hooks/useTrends";
import { arrange, sharedFixes, summarize, type ProjectFilter, type ProjectSort } from "../model/projects";
import { ThreatTrend } from "./ThreatTrend";
import { PosturePanel } from "@/features/posture";

export interface ProjectsViewProps {
  /** The board across all projects, as the overview computed it. */
  view: ReturnType<typeof useBoardView>;
  /** The Projects · Map switch, shown in the projects' header. */
  switcher: ReactNode;
  /** Opens a sheet: a finding, a report or the changes. */
  onSheet: (target: SheetTarget | null) => void;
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

const SORTS: { value: ProjectSort; label: string }[] = [
  { value: "risk", label: "Most at risk" },
  { value: "name", label: "Name" },
  { value: "packages", label: "Most packages" },
  { value: "checked", label: "Last checked" },
];

/**
 * The overview with projects first (DESIGN_SPEC.md §16.4): the situation in one band, a card per project with what
 * to do next, the fixes that several projects share, and the daily summary and intel beside them.
 */
export function ProjectsView({
  view,
  switcher,
  onSheet,
  onOpenBoard,
  onOpenBriefings,
  onOpenProject,
  onAddProject,
  onManageSoftware,
  onManageServices,
  onManageEndpoints,
}: ProjectsViewProps) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const trends = useTrends();
  const [filter, setFilter] = useState<ProjectFilter>("all");
  const [sort, setSort] = useState<ProjectSort>("risk");
  const summaries = useMemo(
    () => summarize(snapshot.folders, snapshot.packages, view.newKeys, trends),
    [snapshot.folders, snapshot.packages, view.newKeys, trends],
  );
  const shown = arrange(summaries, filter, sort);
  const shared = useMemo(() => sharedFixes(snapshot.packages), [snapshot.packages]);
  const count = (f: ProjectFilter) => arrange(summaries, f, sort).length;
  const open = view.packages.filter((p) => p.tier !== "dismissed").length;
  const intel = view.intel.filter((i) => i.relevant && i.band !== "fyi").slice(0, 3);
  const openProject = onOpenProject ?? (() => {});

  return (
    <div className="overview" data-mode="projects">
      <Panel className="ov-status">
        <Panel.Body className="padded ov-status-body">
          <ThreatGauge threat={view.threat} compact />
          <div className="ov-status-counts">
            <span className="section-label">
              Open findings · {plural(open, "package")} in {plural(snapshot.folders.length, "project")}
            </span>
            <SeverityCounters counts={view.counts} selected={null} onSelect={(s) => onOpenBoard(s ?? undefined)} />
          </div>
          <div className="ov-status-changes">
            <span className="section-label">Since you last looked</span>
            {view.changes.since ? (
              <ChangesBar changes={view.changes} onOpen={() => onSheet({ kind: "changes" })} />
            ) : (
              <p className="hint">Changes are compared from the first time you mark the board as seen.</p>
            )}
          </div>
        </Panel.Body>
      </Panel>

      <section className="ov-projects" aria-labelledby="ov-projects-h">
        <div className="ov-projects-head">
          <div className="stack tight">
            <h2 id="ov-projects-h">Projects</h2>
            <span className="meta">{SORTS.find((s) => s.value === sort)?.label} first</span>
          </div>
          <span className="spacer" />
          <ToggleGroup label="Which projects" value={filter} onChange={setFilter}>
            <ToggleGroup.Item value="all">All {count("all")}</ToggleGroup.Item>
            <ToggleGroup.Item value="act">Act now {count("act")}</ToggleGroup.Item>
            <ToggleGroup.Item value="clear">All clear {count("clear")}</ToggleGroup.Item>
          </ToggleGroup>
          <label className="ov-sort">
            Sort
            <select value={sort} onChange={(e) => setSort(SORTS.find((s) => s.value === e.target.value)?.value ?? "risk")}>
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          {switcher}
        </div>
        <div className="ov-cards">
          {shown.map((p) => (
            <ProjectCard
              key={p.folder.id}
              project={p}
              installed={inventory ? (inventory.find((i) => i.folderId === p.folder.id)?.packages ?? []) : null}
              onOpen={(key) => onSheet({ kind: "package", key })}
              onOpenProject={openProject}
            />
          ))}
          {shown.length === 0 && (
            <EmptyState allClear={filter === "act"}>
              <EmptyState.Text>{filter === "act" ? "No project needs action now." : "Every project has something open."}</EmptyState.Text>
            </EmptyState>
          )}
          {onAddProject && (
            <button className="ov-add" onClick={onAddProject}>
              <span>
                <Icon name="plus" size={14} /> Add a project
              </span>
              <span className="meta">Link a folder on this computer or a GitHub repository</span>
            </button>
          )}
        </div>
      </section>

      <div className="ov-right">
        <AttackPaths folderId={null} onOpen={onSheet} />
        <Panel className="ov-shared">
          <Panel.Header>
            <div className="stack tight">
              <Panel.Title>One fix, several projects</Panel.Title>
              <span className="meta">Vulnerable packages more than one project uses: update them once, everywhere.</span>
            </div>
          </Panel.Header>
          <Panel.Body className="padded">
            <SharedFixes fixes={shared} folders={snapshot.folders} onOpen={(key) => onSheet({ kind: "package", key })} />
          </Panel.Body>
        </Panel>
        <EndpointsPanel onManage={onManageEndpoints} />
        <ServicesPanel onManage={onManageServices} />
        <SoftwarePanel className="ov-software" onManage={onManageSoftware} />
        <DailySummary onOpen={(link) => onSheet(parseSummaryLink(link))} onBriefings={onOpenBriefings} />
        <Panel className="ov-intel">
          <Panel.Header>
            <Panel.Title>Live intel</Panel.Title>
            <span className="spacer" />
            <button className="link-btn" onClick={() => onOpenBoard()}>
              Open stream
            </button>
          </Panel.Header>
          <Panel.Body>
            {intel.length === 0 ? (
              <EmptyState>
                <EmptyState.Text>No report concerns your code right now.</EmptyState.Text>
              </EmptyState>
            ) : (
              <div className="cards">
                {intel.map((item) => (
                  <IntelCard key={item.id} item={item} onOpen={() => onSheet({ kind: "intel", id: item.id })} />
                ))}
              </div>
            )}
          </Panel.Body>
        </Panel>
      </div>
      <ThreatTrend className="ov-trend" />
      <PosturePanel className="ov-posture" />
    </div>
  );
}
