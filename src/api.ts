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
