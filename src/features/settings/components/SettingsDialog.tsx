import { Dialog } from "@/shared/ui";
import { ChecksSettings } from "./ChecksSettings";
import { ProjectsSettings } from "./ProjectsSettings";
import { SourcesSettings } from "./SourcesSettings";

export type SettingsTab = "projects" | "sources" | "checks";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "projects", label: "Projects" },
  { id: "sources", label: "Sources" },
  { id: "checks", label: "Checks & alerts" },
];

export interface SettingsDialogProps {
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  onClose: () => void;
  /** Asks for folders to monitor. */
  onAddProject: () => void;
}

/** Settings in a modal, with a section list on the left. */
export function SettingsDialog({ tab, onTab, onClose, onAddProject }: SettingsDialogProps) {
  return (
    <Dialog className="modal" onClose={onClose}>
      <div className="modal-box">
        <Dialog.Header>
          <Dialog.Title>Settings</Dialog.Title>
        </Dialog.Header>
        <div className="settings">
          <nav aria-label="Settings sections">
            {TABS.map((t) => (
              <button key={t.id} aria-current={tab === t.id ? "page" : undefined} onClick={() => onTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="content">
            {tab === "projects" && <ProjectsSettings onAdd={onAddProject} />}
            {tab === "sources" && <SourcesSettings />}
            {tab === "checks" && <ChecksSettings />}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
