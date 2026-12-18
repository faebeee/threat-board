/**
 * Shapes of the data the Rust backend sends. They mirror the serde structs in
 * `src-tauri/src/model.rs` and `src-tauri/src/board.rs` (camelCase on the wire).
 * Times are unix seconds unless a field says otherwise.
 */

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
  risks: Risk[];
  images: ImageRow[];
  changes: Changes;
  fixes: FixRun[];
  summary: Summary | null;
  hasTrivy: boolean;
  writingSummary: boolean;
  summaryError: string | null;
}
