import type { MouseEvent } from "react";
import { api, dragWindow, useSnapshot, type Folder } from "@/shared/api";
import { applyMode, Icon, useAction, useShownMode } from "@/shared/ui";
import { isMac } from "@/shared/lib/platform";
import { ProjectSwitch } from "./ProjectSwitch";
import { liveState } from "../model/status";
import { LiveIndicator } from "./LiveIndicator";
import { ScanMeta } from "./ScanMeta";

export interface TopBarProps {
  /** The name of the screen in view. */
  title: string;
  /** The project in view, or null for all of them. */
  folder: Folder | null;
  /** What the backend is doing, or empty. */
  progress: string;
  /** Picks a project in the project menu. Without it there is no menu: the screen always shows every project. */
  onPick?: (id: string | null) => void;
  onAdd: () => void;
  onSettings: () => void;
}

/** Only the bare title bar drags the window; its controls keep working. */
function onTitleBarMouseDown(e: MouseEvent) {
  if (e.button === 0 && (e.target as HTMLElement).hasAttribute("data-tauri-drag-region")) void dragWindow(e.detail === 2);
}

/** The title bar: screen name, project menu (on screens that have one), scan status, LIVE mark and Check now. */
export function TopBar({ title, folder, progress, onPick, onAdd, onSettings }: TopBarProps) {
  const snapshot = useSnapshot();
  const run = useAction();
  const shown = useShownMode();
  return (
    // The title bar is a drag handle for the mouse; every control in it is a real button.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <header className={`topbar${isMac ? " mac" : ""}`} data-tauri-drag-region onMouseDown={onTitleBarMouseDown}>
      <h1 className="view-title" data-tauri-drag-region>
        {title}
      </h1>
      {snapshot.folders.length > 0 && (
        <>
          {onPick && (
            <ProjectSwitch
              folders={snapshot.folders}
              packages={snapshot.packages}
              current={folder?.id ?? null}
              onPick={onPick}
              onAdd={onAdd}
              onSettings={onSettings}
            />
          )}
          <ScanMeta folders={folder ? [folder] : snapshot.folders} />
        </>
      )}
      <span className="spacer" data-tauri-drag-region />
      <LiveIndicator state={liveState(snapshot, !!progress)} />
      <button
        className="icon-btn plain"
        onClick={() => applyMode(shown === "dark" ? "light" : "dark")}
        aria-label={shown === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        title={shown === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      >
        <Icon name={shown === "dark" ? "sun" : "moon"} size={16} />
      </button>
      <button className="btn" onClick={() => run(api.refresh())} disabled={!!progress} title="Check everything now (⌘R)">
        <Icon name="refresh" size={14} />
        {progress ? "Checking…" : "Check now"}
      </button>
    </header>
  );
}
