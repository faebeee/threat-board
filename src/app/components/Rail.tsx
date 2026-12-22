import { isMac } from "@/shared/lib/platform";
import { APP_VERSION } from "@/shared/lib/version";
import { Icon, type IconName } from "@/shared/ui";

/** The screens of the window. A project's detail has no button of its own: it is reached from the overview. */
export type View = "overview" | "board" | "history" | "briefings" | "room" | "settings" | "project";

const VIEWS: { id: Exclude<View, "settings" | "project">; label: string; icon: IconName; key: string }[] = [
  { id: "overview", label: "Overview", icon: "globe", key: "1" },
  { id: "board", label: "Board", icon: "board", key: "2" },
  { id: "history", label: "Exposure history", icon: "branch", key: "3" },
  { id: "briefings", label: "Briefings", icon: "brief", key: "4" },
  { id: "room", label: "Situation room", icon: "radar", key: "5" },
];

export interface RailProps {
  view: View;
  onView: (view: View) => void;
  /** Before the first project there is nothing to switch between; Settings is always there. */
  showViews: boolean;
}

/** The narrow bar on the left (DESIGN_SPEC.md §16.3): the mark, the screens, settings and the version of the app. */
export function Rail({ view, onView, showViews }: RailProps) {
  return (
    <nav className={isMac ? "rail mac" : "rail"} aria-label="Screens" data-tauri-drag-region>
      <span className="rail-logo" title="Situation Board">
        <Icon name="logo" size={20} color="var(--accent)" width={1.6} />
        <span className="sr">Situation Board</span>
      </span>
      {showViews &&
        VIEWS.map((v) => (
          <button
            key={v.id}
            className="rail-btn"
            aria-label={v.label}
            aria-current={view === v.id || (view === "project" && v.id === "overview") ? "page" : undefined}
            title={`${v.label} (⌘${v.key})`}
            onClick={() => onView(v.id)}
          >
            <Icon name={v.icon} size={18} width={1.6} />
          </button>
        ))}
      <span className="spacer" />
      <button
        className="rail-btn"
        aria-label="Settings"
        aria-current={view === "settings" ? "page" : undefined}
        title="Settings (⌘,)"
        onClick={() => onView("settings")}
      >
        <Icon name="gear" size={18} width={1.6} />
      </button>
      <span className="rail-version" title={`Situation Board ${APP_VERSION}`}>
        <span aria-hidden="true">v{APP_VERSION}</span>
        <span className="sr">Version {APP_VERSION}</span>
      </span>
    </nav>
  );
}
