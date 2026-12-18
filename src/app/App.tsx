import { useState } from "react";
import { api, SnapshotProvider, useLiveSnapshot, useSnapshot } from "@/shared/api";
import { ToastProvider, useAction } from "@/shared/ui";
import { Board } from "@/features/board";
import { FirstRun } from "@/features/onboarding";
import { SettingsDialog, type SettingsTab } from "@/features/settings";
import { ProblemBanner } from "./components/ProblemBanner";
import { StatusBar } from "./components/StatusBar";
import { TopBar } from "./components/TopBar";
import { useAddFolders } from "./hooks/useAddFolders";
import { useFolderDrop } from "./hooks/useFolderDrop";
import { useShortcuts } from "./hooks/useShortcuts";
import { useTicker } from "./hooks/useTicker";

/** The root: providers around the window. */
export function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}

/** Loads the board, then lays out the window. */
function AppShell() {
  const { snapshot, progress } = useLiveSnapshot();
  if (!snapshot) return <p className="loading">Opening the board…</p>;
  return (
    <SnapshotProvider snapshot={snapshot}>
      <Workspace progress={progress} />
    </SnapshotProvider>
  );
}

/** Title bar, problems, the board or the first-run screen, status bar and settings. */
export function Workspace({ progress }: { /** What the backend is doing, or empty. */ progress: string }) {
  const snapshot = useSnapshot();
  const [scope, setScope] = useState<string | null>(null);
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const [intelQuery, setIntelQuery] = useState("");
  const folders = useAddFolders(setScope);
  const dragging = useFolderDrop((paths) => void folders.add(paths));
  const run = useAction();
  useTicker();
  useShortcuts({ r: () => run(api.refresh()), ",": () => setSettings("projects") });

  const choose = () => void folders.choose();
  // With one project there is nothing to choose between.
  const folder = snapshot.folders.find((f) => f.id === scope) ?? (snapshot.folders.length === 1 ? snapshot.folders[0] : null);

  return (
    <div className="app" data-dragging={dragging || undefined}>
      <TopBar folder={folder} progress={progress} onPick={setScope} onAdd={choose} onSettings={() => setSettings("projects")} />
      {progress && <div className="progress-bar" role="status" aria-label={progress} />}
      <ProblemBanner addError={folders.error} errors={snapshot.errors} onDismiss={folders.clearError} />

      <div className="workspace">
        {snapshot.folders.length === 0 ? (
          <FirstRun onChoose={choose} />
        ) : (
          <Board key={folder?.id ?? "all"} folder={folder} intelQuery={intelQuery} onIntelQuery={setIntelQuery} />
        )}
      </div>

      <StatusBar onOpenSources={() => setSettings("sources")} />
      {settings && <SettingsDialog tab={settings} onTab={setSettings} onClose={() => setSettings(null)} onAddProject={choose} />}
    </div>
  );
}
