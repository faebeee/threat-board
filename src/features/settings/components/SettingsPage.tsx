import { ServicesSettings } from "@/features/services";
import { SoftwareSettings } from "@/features/software";
import { AppearanceSettings } from "./AppearanceSettings";
import { ChecksSettings } from "./ChecksSettings";
import { ProjectsSettings } from "./ProjectsSettings";
import { SourcesSettings } from "./SourcesSettings";

export type SettingsTab = "projects" | "software" | "services" | "sources" | "checks" | "appearance";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "projects", label: "Projects" },
  { id: "software", label: "Software" },
  { id: "services", label: "Services" },
  { id: "sources", label: "Sources" },
  { id: "checks", label: "Checks & alerts" },
  { id: "appearance", label: "Appearance" },
];

export interface SettingsPageProps {
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  /** Asks for folders to monitor. */
  onAddProject: () => void;
}

/** The settings screen: a section list on the left and the chosen section beside it. */
export function SettingsPage({ tab, onTab, onAddProject }: SettingsPageProps) {
  return (
    <div className="board">
      <div className="settings panel">
        <nav aria-label="Settings sections">
          {TABS.map((t) => (
            <button key={t.id} aria-current={tab === t.id ? "page" : undefined} onClick={() => onTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <section className="content" aria-label={TABS.find((t) => t.id === tab)?.label}>
          {tab === "projects" && <ProjectsSettings onAdd={onAddProject} />}
          {tab === "software" && <SoftwareSettings />}
          {tab === "services" && <ServicesSettings />}
          {tab === "sources" && <SourcesSettings />}
          {tab === "checks" && <ChecksSettings />}
          {tab === "appearance" && <AppearanceSettings />}
        </section>
      </div>
    </div>
  );
}
