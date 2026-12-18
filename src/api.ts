import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";

export type Tier = "act" | "used" | "indirect" | "dev" | "dismissed";
export type Severity = "critical" | "high" | "moderate" | "low" | "unknown";

export interface Folder {
  id: string;
  name: string;
  path: string;
  lastScan: number;
  error: string | null;
  packageCount: number;
  unchecked: number;
  lockfiles: { path: string; ecosystem: string; packageCount: number; warning: string | null }[];
  uncovered: string[];
}

export interface Finding {
  id: string;
  cve: string | null;
  summary: string;
  severity: Severity;
  score: number | null;
  epss: number | null;
  kev: { name: string; description: string; added: string; ransomware: boolean } | null;
  malware: boolean;
  informational: boolean;
  fix: string | null;
  published: string;
  tier: Tier;
  dismissed: string | null;
}

export interface PackageRow {
  key: string;
  folderId: string;
  ecosystem: string;
  name: string;
  tier: Tier;
  reason: string;
  severity: Severity;
  exploited: boolean;
  malware: boolean;
  epss: number | null;
  direct: boolean;
  dev: boolean;
  traceable: boolean;
  installs: { version: string; lockfile: string }[];
  imports: { path: string; line: number; test: boolean }[];
  importCount: number;
  fix: string | null;
  unfixed: number;
  advisories: Finding[];
}

export interface Advisory {
  id: string;
  cve: string | null;
  summary: string;
  description: string;
  severity: Severity;
  kind: "reviewed" | "malware" | "exploited";
  published: string;
  url: string;
  packages: string[];
  exploited: boolean;
  status: "affected" | "installed" | "none";
  folders: string[];
}

export interface NewsItem {
  id: string;
  sourceId: string;
  title: string;
  summary: string;
  url: string;
  published: number;
  cves: string[];
  /** Reports with the same value are about the same event. */
  group: string;
  mentions: { label: string; finding: boolean; folders: string[] }[];
}

export interface Source {
  id: string;
  kind: "rss" | "x";
  name: string;
  target: string;
  enabled: boolean;
  lastFetch: number;
  error: string | null;
}

export interface Settings {
  intervalMinutes: number;
  xIntervalMinutes: number;
  notifications: boolean;
  releaseDates: boolean;
  summaryProvider: "off" | "auto" | "apple" | "ollama";
  summaryModel: string;
  summaryHour: number;
}

export type RiskKind = "secret" | "action" | "release" | "eol" | "script";

export interface Place {
  path: string;
  /** 0 when only the file is known. */
  line: number;
}

export interface Risk {
  key: string;
  id: string;
  folderId: string;
  kind: RiskKind;
  severity: "critical" | "high" | "moderate" | "low" | "note";
  title: string;
  detail: string;
  advice: string;
  places: Place[];
  url: string;
  dismissed: string | null;
  fixable: boolean;
}

export interface ImageRow {
  key: string;
  folderId: string;
  image: string;
  floating: boolean;
  places: Place[];
  notes: string[];
  scan: {
    at: number;
    running: boolean;
    error: string | null;
    critical: number;
    high: number;
    other: number;
    fixable: number;
    top: { id: string; package: string; installed: string; fixed: string; severity: Severity; title: string }[];
  } | null;
}

export interface Change {
  key: string;
  risk: boolean;
  folderId: string;
  title: string;
  detail: string;
  rank: number;
}

export interface Changes {
  since: number;
  new: Change[];
  worse: Change[];
  resolved: Change[];
}

export interface FixPlan {
  title: string;
  command: string | null;
  steps: string[];
  tests: string | null;
  blocked: string | null;
}

export interface FixRun {
  id: string;
  target: string;
  title: string;
  branch: string;
  status: "running" | "done" | "passed" | "failed" | "error";
  message: string;
  log: string;
  started: number;
  finished: number;
}

export interface Summary {
  at: number;
  headline: string;
  points: { text: string; link: string }[];
  model: string;
}

export interface SummaryModels {
  appleProblem: string | null;
  ollamaRunning: boolean;
  ollama: string[];
}

export type Ring = "code" | "runs" | "ships";
export type HealthState = "operational" | "degraded" | "incident" | "unknown";

export interface Incident {
  name: string;
  stage: string;
  impact: string;
  started: string;
  url: string;
  components: string[];
}

export interface Health {
  state: HealthState;
  description: string;
  incidents: Incident[];
  checked: number;
  okAt: number;
  error: string | null;
  lastKnown: string | null;
}

export interface Service {
  key: string;
  folderId: string;
  id: string;
  name: string;
  category: string;
  ring: Ring;
  origin: "detected" | "custom";
  hidden: boolean;
  evidence: string[];
  role: string;
  statusPage: string | null;
  checkUrl: string | null;
  countMentions: boolean;
  health: Health | null;
}

export interface CatalogEntry {
  id: string;
  name: string;
  category: string;
  ring: Ring;
  statusPage: string | null;
}

export interface ServiceInput {
  id: string | null;
  catalogId: string | null;
  name: string;
  category: string;
  ring: Ring;
  role: string;
  statusPage: string | null;
  checkUrl: string | null;
  countMentions: boolean;
}

export interface Snapshot {
  folders: Folder[];
  packages: PackageRow[];
  advisories: Advisory[];
  news: NewsItem[];
  sources: Source[];
  settings: Settings;
  lastCheck: number;
  errors: string[];
  hasXToken: boolean;
  services: Service[];
  lastHealth: number;
  risks: Risk[];
  images: ImageRow[];
  changes: Changes;
  fixes: FixRun[];
  summary: Summary | null;
  hasTrivy: boolean;
  writingSummary: boolean;
  summaryError: string | null;
}

export const api = {
  refresh: () => invoke<void>("refresh"),
  addFolder: (path: string) => invoke<string>("add_folder", { path }),
  removeFolder: (id: string) => invoke<void>("remove_folder", { id }),
  setDismissed: (rowKey: string, advisories: string[], reason: string | null) =>
    invoke<void>("set_dismissed", { rowKey, advisories, reason }),
  addSource: (input: string) => invoke<void>("add_source", { input }),
  removeSource: (id: string) => invoke<void>("remove_source", { id }),
  toggleSource: (id: string, enabled: boolean) => invoke<void>("toggle_source", { id, enabled }),
  setXToken: (token: string) => invoke<void>("set_x_token", { token }),
  setSettings: (settings: Settings) => invoke<void>("set_settings", { settings }),
  reveal: (folderId: string, path: string) => invoke<void>("reveal", { folderId, path }),
  catalog: () => invoke<CatalogEntry[]>("catalog"),
  saveService: (folderId: string, service: ServiceInput) => invoke<void>("save_service", { folderId, service }),
  removeService: (folderId: string, id: string) => invoke<void>("remove_service", { folderId, id }),
  restoreServices: (folderId: string) => invoke<void>("restore_services", { folderId }),
  checkServices: () => invoke<void>("check_services"),
  markSeen: () => invoke<void>("mark_seen"),
  scanImage: (image: string) => invoke<void>("scan_image", { image }),
  summaryModels: () => invoke<SummaryModels>("summary_models"),
  writeSummary: () => invoke<void>("write_summary"),
  fixPlan: (target: string) => invoke<FixPlan>("fix_plan", { target }),
  startFix: (target: string, tests: boolean) => invoke<string>("start_fix", { target, tests }),
  stopFix: (id: string) => invoke<void>("stop_fix", { id }),
};

export function useBoard() {
  const [board, setBoard] = useState<Snapshot | null>(null);
  const [progress, setProgress] = useState("");
  const load = useCallback(() => invoke<Snapshot>("snapshot").then(setBoard), []);

  useEffect(() => {
    const subscriptions = [
      listen("changed", load),
      listen<{ message: string }>("progress", (e) => setProgress(e.payload.message)),
    ];
    Promise.all(subscriptions).then(load);
    return () => subscriptions.forEach((s) => s.then((off) => off()));
  }, [load]);

  return { board, progress };
}
