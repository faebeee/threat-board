import type { MouseEvent } from "react";
import { api, dragWindow, useSnapshot, type Folder } from "@/shared/api";
import { Icon, useAction } from "@/shared/ui";
import { isMac } from "@/shared/lib/platform";
import { ProjectSwitch } from "./ProjectSwitch";
import { liveState } from "../model/status";
import { LiveIndicator } from "./LiveIndicator";
import { ScanMeta } from "./ScanMeta";

export interface TopBarProps {
  folder: Folder | null;
  /** What the backend is doing, or empty. */
  progress: string;
  onPick: (id: string | null) => void;
  onAdd: () => void;
  onSettings: () => void;
}

/** Only the bare title bar drags the window; its controls keep working. */
function onTitleBarMouseDown(e: MouseEvent) {
  if (e.button === 0 && (e.target as HTMLElement).hasAttribute("data-tauri-drag-region")) void dragWindow(e.detail === 2);
}

/** The title bar: brand, project menu, scan status, LIVE mark, Check now and Settings. */
export function TopBar({ folder, progress, onPick, onAdd, onSettings }: TopBarProps) {
  const snapshot = useSnapshot();
  const run = useAction();
  return (
    // The title bar is a drag handle for the mouse; every control in it is a real button.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <header className={`topbar${isMac ? " mac" : ""}`} data-tauri-drag-region onMouseDown={onTitleBarMouseDown}>
      <span className="brand">
        <Icon name="logo" size={18} color="var(--accent)" />
        Situation Board
      </span>
      {snapshot.folders.length > 0 && (
        <>
          <ProjectSwitch
            folders={snapshot.folders}
            packages={snapshot.packages}
            current={folder?.id ?? null}
            onPick={onPick}
            onAdd={onAdd}
            onSettings={onSettings}
          />
          <ScanMeta folders={folder ? [folder] : snapshot.folders} />
        </>
      )}
      <span className="spacer" data-tauri-drag-region />
      <LiveIndicator state={liveState(snapshot, !!progress)} />
      <button className="btn" onClick={() => run(api.refresh())} disabled={!!progress} title="Check everything now (⌘R)">
        <Icon name="refresh" size={14} />
        {progress ? "Checking…" : "Check now"}
      </button>
      <button className="icon-btn" aria-label="Settings" title="Settings (⌘,)" onClick={onSettings}>
        <Icon name="gear" />
      </button>
    </header>
  );
}
