import { useState } from "react";
import { api, SnapshotProvider, useLiveSnapshot, useSnapshot } from "@/shared/api";
import { ToastProvider, useAction } from "@/shared/ui";
import type { Severity } from "@/shared/api";
import { Board, Overview, ProjectPage, SituationRoom } from "@/features/board";
import { BriefingsPage } from "@/features/briefings";
import { HistoryView } from "@/features/history";
import { FirstRun } from "@/features/onboarding";
import { AddProjectDialog, ProjectSettingsPage, type ProjectTab } from "@/features/projects";
import { SettingsPage, type SettingsTab } from "@/features/settings";
import { ProblemBanner } from "./components/ProblemBanner";
import { Rail, type View } from "./components/Rail";
import { StatusBar } from "./components/StatusBar";
import { TopBar } from "./components/TopBar";
import { useAddFolders } from "./hooks/useAddFolders";
import { useFolderDrop } from "./hooks/useFolderDrop";
import { useShortcuts } from "./hooks/useShortcuts";
import { useTicker } from "./hooks/useTicker";

const TITLES: Record<View, string> = {
  overview: "Situation",
  board: "Board",
  history: "Exposure history",
  briefings: "Briefings",
  settings: "Settings",
  project: "Project",
  "project-settings": "Project settings",
  room: "Situation room",
};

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

/** Rail, title bar, problems, the screen in view (or the first-run screen) and the status bar. */
export function Workspace({ progress }: { /** What the backend is doing, or empty. */ progress: string }) {
  const snapshot = useSnapshot();
  const [scope, setScope] = useState<string | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("checks");
  const [projectTab, setProjectTab] = useState<ProjectTab>("general");
  const [adding, setAdding] = useState(false);
  const [intelQuery, setIntelQuery] = useState("");
  const [view, setView] = useState<View>("overview");
  const [boardSeverity, setBoardSeverity] = useState<Severity | null>(null);
  const folders = useAddFolders(setScope);
  const dragging = useFolderDrop((paths) => void folders.add(paths));
  const run = useAction();
  useTicker();
  const show = (next: View, severity: Severity | null = null) => {
    setBoardSeverity(severity);
    setView(next);
  };
  const openSettings = (tab: SettingsTab) => {
    setSettingsTab(tab);
    setView("settings");
  };
  /** Opens the settings of a project, or of the one in view. */
  const openProjectSettings = (tab: ProjectTab, id?: string) => {
    if (id) setScope(id);
    setProjectTab(tab);
    setView("project-settings");
  };
  const openProject = (id: string) => {
    setScope(id);
    show("project");
  };
  useShortcuts({
    r: () => run(api.refresh()),
    ",": () => show("settings"),
    "1": () => show("overview"),
    "2": () => show("board"),
    "3": () => show("history"),
    "4": () => show("briefings"),
    "5": () => show("room"),
  });

  const choose = () => void folders.choose();
  // With one project there is nothing to choose between.
  const allProjects = view === "overview" || view === "room";
  const folder = snapshot.folders.find((f) => f.id === scope) ?? (snapshot.folders.length === 1 ? snapshot.folders[0] : null);

  return (
    <div className="app" data-dragging={dragging || undefined}>
      <Rail view={view} onView={(v) => show(v)} showViews={snapshot.folders.length > 0} />
      <div className="main">
        <TopBar
          title={snapshot.folders.length === 0 && view !== "settings" ? "Welcome" : TITLES[view]}
          // The overview and the situation room always show every project, so they have no project menu.
          folder={allProjects ? null : folder}
          progress={progress}
          onPick={allProjects ? undefined : setScope}
          onAdd={() => setAdding(true)}
          onSettings={() => openProjectSettings("general")}
        />
        {progress && <div className="progress-bar" role="status" aria-label={progress} />}
        <ProblemBanner addError={folders.error} errors={snapshot.errors} onDismiss={folders.clearError} />

        <div className="workspace">
          {view === "settings" ? (
            <SettingsPage tab={settingsTab} onTab={setSettingsTab} />
          ) : snapshot.folders.length === 0 ? (
            <FirstRun onChoose={choose} onGithub={() => setAdding(true)} />
          ) : view === "history" ? (
            <HistoryView />
          ) : view === "briefings" ? (
            <BriefingsPage />
          ) : view === "room" ? (
            <SituationRoom
              busy={!!progress}
              onOpenBoard={(severity) => show("board", severity ?? null)}
              onOpenBriefings={() => show("briefings")}
              onOpenProject={openProject}
            />
          ) : view === "project" ? (
            <ProjectPage
              folder={folder}
              onScope={setScope}
              onBack={() => show("overview")}
              onOpenBoard={(severity) => show("board", severity ?? null)}
              onSettings={(section) => openProjectSettings(section ?? "general")}
            />
          ) : view === "project-settings" ? (
            <ProjectSettingsPage
              folder={folder}
              tab={projectTab}
              onTab={setProjectTab}
              onScope={setScope}
              onOpenProject={openProject}
              onGeneralChecks={() => openSettings("checks")}
              onAllServices={() => openSettings("services")}
              onRemoved={() => {
                setScope(null);
                show("overview");
              }}
            />
          ) : view === "overview" ? (
            <Overview
              busy={!!progress}
              onOpenBoard={(severity) => show("board", severity ?? null)}
              onOpenBriefings={() => show("briefings")}
              onOpenProject={openProject}
              onAddProject={() => setAdding(true)}
              onManageSoftware={(id) => openProjectSettings("software", id)}
              onManageServices={() => openSettings("services")}
              onManageEndpoints={(id) => openProjectSettings("endpoints", id)}
            />
          ) : (
            <Board
              key={folder?.id ?? "all"}
              folder={folder}
              intelQuery={intelQuery}
              onIntelQuery={setIntelQuery}
              initialSeverity={boardSeverity}
              onOpenBriefings={() => show("briefings")}
            />
          )}
        </div>

        <StatusBar
          onOpenSources={() => openSettings("sources")}
          onOpenServices={() => openSettings("services")}
          onOpenEndpoints={(id) => openProjectSettings("endpoints", id)}
        />
      </div>
      {adding && <AddProjectDialog onChooseFolder={choose} onAdded={openProject} onGithub={() => openSettings("github")} onClose={() => setAdding(false)} />}
    </div>
  );
}
