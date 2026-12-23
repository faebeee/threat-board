import { ServicesSettings } from "@/features/services";
import { AppearanceSettings } from "./AppearanceSettings";
import { ChecksSettings } from "./ChecksSettings";
import { GithubSettings } from "./GithubSettings";
import { SourcesSettings } from "./SourcesSettings";

export type SettingsTab = "checks" | "sources" | "services" | "github" | "appearance";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "checks", label: "Checks & alerts" },
  { id: "sources", label: "Sources" },
  { id: "services", label: "Services" },
  { id: "github", label: "GitHub" },
  { id: "appearance", label: "Appearance" },
];

export interface SettingsPageProps {
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
}

/** The settings screen: a section list on the left and the chosen section beside it. What belongs to one project is in its own settings. */
export function SettingsPage({ tab, onTab }: SettingsPageProps) {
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
          {tab === "services" && <ServicesSettings />}
          {tab === "sources" && <SourcesSettings />}
          {tab === "checks" && <ChecksSettings />}
          {tab === "github" && <GithubSettings />}
          {tab === "appearance" && <AppearanceSettings />}
        </section>
      </div>
    </div>
  );
}
