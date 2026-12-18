import { invoke } from "@tauri-apps/api/core";
import type { Decision, ExposureAnswer, ExposureQuery, FixPlan, ReportFormat, Settings, Snapshot, SummaryModels } from "./types";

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
  reveal: (folderId: string, path: string) => invoke<void>("reveal", { folderId, path }),
  /** Starts comparing "what changed" from now on. */
  markSeen: () => invoke<void>("mark_seen"),
  scanImage: (image: string) => invoke<void>("scan_image", { image }),
  summaryModels: () => invoke<SummaryModels>("summary_models"),
  writeSummary: () => invoke<void>("write_summary"),
  fixPlan: (target: string) => invoke<FixPlan>("fix_plan", { target }),
  /** Starts applying a fix on a new branch and resolves with the run id. */
  startFix: (target: string, tests: boolean) => invoke<string>("start_fix", { target, tests }),
  stopFix: (id: string) => invoke<void>("stop_fix", { id }),
};

export type Api = typeof api;
