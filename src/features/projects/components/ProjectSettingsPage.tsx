import { useSnapshot, type Folder } from "@/shared/api";
import { ProjectEndpoints } from "@/features/endpoints";
import { ProjectServices } from "@/features/services";
import { ProjectSoftware } from "@/features/software";
import { EmptyState } from "@/shared/ui";
import { ProjectChecks } from "./ProjectChecks";
import { ProjectGeneral } from "./ProjectGeneral";

/** The sections of a project's settings. */
export type ProjectTab = "general" | "checks" | "software" | "services" | "endpoints";

const TABS: { id: ProjectTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "checks", label: "Checks" },
  { id: "software", label: "Software" },
  { id: "services", label: "Services" },
  { id: "endpoints", label: "Endpoints" },
];

export interface ProjectSettingsPageProps {
  /** The project to set up, or null to ask which one. */
  folder: Folder | null;
  tab: ProjectTab;
  onTab: (tab: ProjectTab) => void;
  /** Shows another project. */
  onScope: (folderId: string) => void;
  /** Opens the project's detail screen. */
  onOpenProject: (folderId: string) => void;
  /** Opens the general check settings. */
  onGeneralChecks: () => void;
  /** Opens the list of every service. */
  onAllServices: () => void;
  /** The project is no longer monitored. */
  onRemoved: () => void;
}

/**
 * Everything that belongs to one project (DESIGN_SPEC.md §16.21): its name, importance and reports, which checks run,
 * and the software, services and endpoints it relies on.
 */
export function ProjectSettingsPage({ folder, tab, onTab, onScope, onOpenProject, onGeneralChecks, onAllServices, onRemoved }: ProjectSettingsPageProps) {
  const { folders, software, services, endpoints } = useSnapshot();
  if (!folder) {
    return (
      <div className="pj pj-empty">
        <EmptyState>
          <EmptyState.Title>Which project?</EmptyState.Title>
          <EmptyState.Text>Each project has its own name, checks, software, services and endpoints.</EmptyState.Text>
        </EmptyState>
        <div className="pj-pick" role="group" aria-label="Projects">
          {folders.map((f) => (
            <button key={f.id} className="btn" onClick={() => onScope(f.id)}>
              {f.name}
            </button>
          ))}
        </div>
      </div>
    );
  }
  const counts: Partial<Record<ProjectTab, number>> = {
    software: software.products.filter((p) => p.folderId === folder.id).length,
    services: services.watched.filter((s) => s.folderIds.includes(folder.id)).length,
    endpoints: endpoints.filter((e) => e.folderId === folder.id).length,
  };
  return (
    <div className="board">
      <div className="settings panel">
        <nav aria-label={`Settings of ${folder.name}`}>
          <button className="settings-back" onClick={() => onOpenProject(folder.id)}>
            <span className="clip">Open {folder.name}</span>
          </button>
          {TABS.map((t) => {
            const count = counts[t.id];
            return (
              <button key={t.id} aria-current={tab === t.id ? "page" : undefined} onClick={() => onTab(t.id)}>
                {t.label}
                {count ? <span className="settings-count">{count}</span> : null}
              </button>
            );
          })}
        </nav>
        {/* The key starts every field afresh when another project is picked. */}
        <section key={folder.id} className="content" aria-label={TABS.find((t) => t.id === tab)?.label}>
          {tab === "general" && <ProjectGeneral folder={folder} onRemoved={onRemoved} />}
          {tab === "checks" && <ProjectChecks folder={folder} onGeneral={onGeneralChecks} />}
          {tab === "software" && <ProjectSoftware folder={folder} />}
          {tab === "services" && <ProjectServices folder={folder} onAll={onAllServices} />}
          {tab === "endpoints" && <ProjectEndpoints folder={folder} />}
        </section>
      </div>
    </div>
  );
}
