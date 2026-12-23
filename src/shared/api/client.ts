import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { demoInvoke, isDemo } from "./demo";
import type {
  AgentPrompt,
  Briefing,
  BriefingMeta,
  Decision,
  EndpointInput,
  ExposureAnswer,
  ExposureQuery,
  FixPlan,
  Inventory,
  LevelHistory,
  ProjectInput,
  PromptScope,
  RepoInfo,
  ReportFormat,
  Settings,
  Snapshot,
  SummaryModels,
  TrackSoftware,
  Trend,
} from "./types";

/** Sends a command to the backend, or answers it from the demo data while demo mode is on. */
function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (isDemo()) return demoInvoke<T>(command, args);
  return args === undefined ? tauriInvoke<T>(command) : tauriInvoke<T>(command, args);
}

/**
 * Typed wrappers around the Tauri commands registered in `src-tauri/src/lib.rs`.
 * This is the only module that calls `invoke`, so components never deal with command names.
 * Every call rejects with the backend's error message as a string.
 */
export const api = {
  /** The whole board, already ranked by the backend. */
  snapshot: () => invoke<Snapshot>("snapshot"),
  /** Checks projects, advisories and feeds now. */
  refresh: () => invoke<void>("refresh"),
  /** Starts monitoring a folder and resolves with its id. */
  addFolder: (path: string) => invoke<string>("add_folder", { path }),
  /** Starts monitoring a GitHub repository, named `owner/name` or by link; null branch means its default branch. Returns the project id. */
  addRepo: (repo: string, branch: string | null) => invoke<string>("add_repo", { repo, branch }),
  githubUseGh: () => invoke<void>("github_use_gh"),
  githubSetToken: (token: string) => invoke<void>("github_set_token", { token }),
  /** Starts device sign-in; the code to enter appears as `githubDevice` in the snapshot. */
  githubDevice: () => invoke<void>("github_device"),
  githubCancelDevice: () => invoke<void>("github_cancel_device"),
  githubDisconnect: () => invoke<void>("github_disconnect"),
  githubRepos: () => invoke<RepoInfo[]>("github_repos"),
  /** Changes the name, importance and checks of a project. */
  updateProject: (id: string, input: ProjectInput) => invoke<void>("update_project", { id, input }),
  removeFolder: (id: string) => invoke<void>("remove_folder", { id }),
  /** Sets advisories of a row, or one risk (row `<folder>|risk`), aside. The backend records the facts it relied on. */
  dismiss: (rowKey: string, advisories: string[], decision: Decision) => invoke<void>("set_dismissed", { rowKey, advisories, decision }),
  /** Undoes a dismissal. */
  restore: (rowKey: string, advisories: string[]) => invoke<void>("set_dismissed", { rowKey, advisories, decision: { reason: null } }),
  /** Every time matching versions of a package were in a lockfile, from the git history of each project. */
  exposure: (query: ExposureQuery) => invoke<ExposureAnswer>("exposure", { query }),
  /** Writes an SBOM or a VEX file of a project to `path`. */
  exportReport: (folderId: string, format: ReportFormat, path: string) => invoke<void>("export_report", { folderId, format, path }),
  addSource: (input: string) => invoke<void>("add_source", { input }),
  removeSource: (id: string) => invoke<void>("remove_source", { id }),
  toggleSource: (id: string, enabled: boolean) => invoke<void>("toggle_source", { id, enabled }),
  /** Saves the X token in the system keychain; an empty string removes it. */
  setXToken: (token: string) => invoke<void>("set_x_token", { token }),
  setSettings: (settings: Settings) => invoke<void>("set_settings", { settings }),
  /** Shows a file of a project in the file manager. An empty path shows the project folder. */
  /** Shows a file in the file manager, or at `line` on GitHub for a repository monitored from there. */
  reveal: (folderId: string, path: string, line = 0) => invoke<void>("reveal", { folderId, path, line }),
  /** Starts comparing "what changed" from now on. */
  markSeen: () => invoke<void>("mark_seen"),
  scanImage: (image: string) => invoke<void>("scan_image", { image }),
  summaryModels: () => invoke<SummaryModels>("summary_models"),
  /** Writes the briefing for the last complete period again, and the overview's summary with it. */
  writeSummary: () => invoke<void>("write_summary"),
  /** Kept briefings that contain every word of the query, newest first. */
  briefings: (query: string) => invoke<BriefingMeta[]>("briefings", { query }),
  /** Every installed package of every project and of this computer. */
  inventory: () => invoke<Inventory[]>("inventory"),
  /** Open vulnerable packages per project, one count per day for the last 14 days, oldest first. */
  trends: () => invoke<Trend[]>("trends"),
  threatHistory: () => invoke<LevelHistory[]>("threat_history"),
  saveWeeklyReport: (path: string) => invoke<void>("save_weekly_report", { path }),
  /** One kept briefing; null if there is none with that id. */
  briefing: (id: string) => invoke<Briefing | null>("briefing", { id }),
  fixPlan: (target: string) => invoke<FixPlan>("fix_plan", { target }),
  /** Starts applying a fix on a new branch and resolves with the run id. */
  startFix: (target: string, tests: boolean) => invoke<string>("start_fix", { target, tests }),
  stopFix: (id: string) => invoke<void>("stop_fix", { id }),
  /** A prompt asking a coding agent to fix one project's open findings. */
  agentPrompt: (folderId: string, scope: PromptScope) => invoke<AgentPrompt>("agent_prompt", { folderId, scope }),
  /** Starts tracking software in a project, from the catalog or by name; resolves with its id. */
  trackSoftware: (input: TrackSoftware) => invoke<string>("track_software", { input }),
  /** Sets the version a project uses of tracked software, empty for the one found on this computer. */
  updateSoftware: (folderId: string, id: string, version: string) => invoke<void>("update_software", { folderId, id, version }),
  /** Stops tracking software in a project; an empty project means software that is not connected yet. */
  untrackSoftware: (folderId: string, id: string) => invoke<void>("untrack_software", { folderId, id }),
  /** Moves software that is not connected to a project into the given ones. */
  connectSoftware: (id: string, folderIds: string[]) => invoke<void>("connect_software", { id, folderIds }),
  /** Stops suggesting software the app found. */
  ignoreSoftware: (id: string) => invoke<void>("ignore_software", { id }),
  /** Watches the status page of a service, given by a common name such as "GitHub" or by its address, for a project unless it is null. */
  addService: (input: string, folderId: string | null) => invoke<void>("add_service", { input, folderId }),
  /** Sets which projects rely on a service; none is fine. */
  setServiceProjects: (id: string, folderIds: string[]) => invoke<void>("set_service_projects", { id, folderIds }),
  removeService: (id: string) => invoke<void>("remove_service", { id }),
  /** Watches one of your own web addresses, and checks it right away. */
  addEndpoint: (input: EndpointInput) => invoke<void>("add_endpoint", { input }),
  removeEndpoint: (id: string) => invoke<void>("remove_endpoint", { id }),
};

export type Api = typeof api;
