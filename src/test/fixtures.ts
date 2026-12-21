/** Factories for test data. Each returns a complete, valid object; pass only what a test is about. */
import type { IntelItem } from "@/features/intel";
import type {
  TrackedSoftware,
  Advisory,
  Briefing,
  BriefingMeta,
  Changes,
  Finding,
  FixRun,
  Folder,
  ImageRow,
  NewsItem,
  PackageRow,
  Risk,
  Settings,
  Snapshot,
  Source,
} from "@/shared/api";

/** A fixed "now" for tests that format times: 2026-12-18 10:00 UTC. */
export const NOW = Date.UTC(2026, 11, 18, 10) / 1000;

export const makeFolder = (o: Partial<Folder> = {}): Folder => ({
  id: "/work/shop",
  name: "shop",
  path: "/Users/me/work/shop",
  lastScan: NOW - 300,
  error: null,
  packageCount: 120,
  unchecked: 0,
  lockfiles: [{ path: "package-lock.json", ecosystem: "npm", packageCount: 120, warning: null }],
  uncovered: [],
  remote: null,
  ...o,
});

export const makeFinding = (o: Partial<Finding> = {}): Finding => ({
  id: "GHSA-35jh-r3h4-6jhm",
  cve: "CVE-2021-23337",
  summary: "Command Injection in lodash",
  severity: "high",
  score: 7.2,
  epss: 0.21,
  kev: null,
  malware: false,
  informational: false,
  fix: "4.17.21",
  published: "2021-02-15T00:00:00Z",
  tier: "used",
  dismissed: null,
  status: null,
  review: null,
  reopened: null,
  reach: null,
  ...o,
});

export const makePackage = (o: Partial<PackageRow> = {}): PackageRow => {
  const folderId = o.folderId ?? "/work/shop";
  const ecosystem = o.ecosystem ?? "npm";
  const name = o.name ?? "lodash";
  return {
    key: `${folderId}|${ecosystem}|${name}`,
    folderId,
    ecosystem,
    name,
    tier: "used",
    reason: "Your code imports it",
    severity: "high",
    exploited: false,
    malware: false,
    epss: 0.21,
    direct: true,
    dev: false,
    traceable: true,
    installs: [{ version: "4.17.15", lockfile: "package-lock.json" }],
    imports: [{ path: "src/index.ts", line: 1, test: false }],
    importCount: 1,
    fix: "4.17.21",
    upgrade: { from: "4.17.15", to: "4.17.21", kind: "patch", breaking: false, latest: null, notes: "https://github.com/lodash/lodash/releases" },
    unfixed: 0,
    advisories: [makeFinding()],
    ...o,
  };
};

export const makeRisk = (o: Partial<Risk> = {}): Risk => ({
  key: "/work/shop|risk|secret:1",
  id: "secret:1",
  folderId: "/work/shop",
  kind: "secret",
  severity: "critical",
  title: "Stripe live key in .env",
  detail: "A value that looks like a Stripe live key is in a file that git does not ignore.",
  advice: "Revoke it at Stripe and move it out of the code.",
  places: [{ path: ".env", line: 1 }],
  url: "",
  dismissed: null,
  review: null,
  reopened: null,
  fixable: false,
  ...o,
});

export const makeImage = (o: Partial<ImageRow> = {}): ImageRow => ({
  key: "/work/shop|image|node:16",
  folderId: "/work/shop",
  image: "node:16-alpine",
  floating: false,
  places: [{ path: "Dockerfile", line: 1 }],
  notes: [],
  scan: null,
  ...o,
});

export const makeAdvisory = (o: Partial<Advisory> = {}): Advisory => ({
  id: "GHSA-35jh-r3h4-6jhm",
  cve: "CVE-2021-23337",
  summary: "Command Injection in lodash",
  description: "lodash versions prior to 4.17.21 are vulnerable to command injection.",
  severity: "high",
  kind: "reviewed",
  published: new Date((NOW - 3600) * 1000).toISOString(),
  url: "https://github.com/advisories/GHSA-35jh-r3h4-6jhm",
  packages: ["lodash"],
  exploited: false,
  status: "affected",
  products: [],
  folders: ["/work/shop"],
  ...o,
});

export const makeNews = (o: Partial<NewsItem> = {}): NewsItem => ({
  id: "rss:feed#1",
  sourceId: "rss:feed",
  title: "Attackers exploit a new bug",
  summary: "A report.",
  url: "https://news.example/1",
  published: NOW - 3600,
  cves: [],
  group: "",
  mentions: [],
  ...o,
});

export const makeSource = (o: Partial<Source> = {}): Source => ({
  id: "rss:feed",
  kind: "rss",
  name: "Security News",
  target: "https://news.example/feed",
  enabled: true,
  lastFetch: NOW - 600,
  error: null,
  ...o,
});

export const makeSettings = (o: Partial<Settings> = {}): Settings => ({
  intervalMinutes: 60,
  xIntervalMinutes: 180,
  notifications: true,
  releaseDates: true,
  packageHealth: true,
  codeScan: true,
  summaryProvider: "auto",
  summaryModel: "",
  briefingMinute: 360,
  machine: true,
  extensionLookup: false,
  updates: true,
  nvd: false,
  ...o,
});

export const makeChanges = (o: Partial<Changes> = {}): Changes => ({ since: 0, new: [], worse: [], resolved: [], ...o });

export const makeFixRun = (o: Partial<FixRun> = {}): FixRun => ({
  id: "run-1",
  target: "/work/shop|npm|lodash",
  title: "Update lodash to 4.17.21",
  branch: "situation-board/update-lodash-to-4.17.21",
  status: "passed",
  message: "The change is committed and your tests pass",
  log: "$ npm test\nok",
  started: NOW - 120,
  finished: NOW - 60,
  ...o,
});

export const makeSnapshot = (o: Partial<Snapshot> = {}): Snapshot => ({
  folders: [makeFolder()],
  packages: [],
  advisories: [],
  news: [],
  sources: [makeSource()],
  settings: makeSettings(),
  lastCheck: NOW - 300,
  errors: [],
  hasXToken: false,
  risks: [],
  images: [],
  changes: makeChanges(),
  fixes: [],
  summary: null,
  machine: { scanned: 0, tools: 0, extensions: 0, mcpServers: 0, credentials: 0 },
  software: { products: [], suggestions: [], catalog: [] },
  histories: [],
  github: { login: null, method: null, error: null, deviceFlow: true },
  githubDevice: null,
  hasTrivy: false,
  hasOpengrep: false,
  writingSummary: false,
  summaryError: null,
  update: null,
  ...o,
});

/** A ranked entry of the intel stream; by default a news report that does not concern the projects. */
export const makeIntelItem = (o: Partial<IntelItem> = {}): IntelItem => ({
  id: "rss:feed#1",
  kind: "news",
  title: "Attackers exploit a new bug",
  summary: "",
  url: "https://news.example/1",
  source: "Security News",
  published: NOW - 3600,
  cves: [],
  severity: null,
  exploited: false,
  band: "fyi",
  relevant: false,
  tag: "not in your stack",
  note: "",
  evidence: [],
  rows: [],
  folders: [],
  related: [],
  ...o,
});

/** A kept briefing for the 24 hours up to 06:00 on the day of `NOW`, with one new finding and one news report. */
export function makeBriefing(o: Partial<Briefing> = {}): Briefing {
  const to = NOW - 4 * 3600;
  return {
    id: "2026-12-18",
    from: to - 86_400,
    to,
    written: NOW - 3600,
    headline: "1 new finding, 1 news report.",
    model: "",
    counts: { new: 1, resolved: 0, open: 0, news: 1 },
    points: [],
    sections: [
      {
        kind: "new",
        title: "New or more urgent",
        more: 0,
        items: [
          { text: "lodash 4.17.15", detail: "Command Injection in lodash", project: "shop", level: "critical", url: "", link: `package:${makePackage().key}` },
        ],
      },
      {
        kind: "news",
        title: "In the news",
        more: 0,
        items: [{ text: "A worm in npm", detail: "2 sources", project: "", level: "note", url: "https://example.com/worm", link: "news:n1" }],
      },
    ],
    ...o,
  };
}

/** The list entry of a briefing. */
export function makeBriefingMeta(o: Partial<BriefingMeta> = {}): BriefingMeta {
  const { id, from, to, written, headline, model, counts } = makeBriefing();
  return { id, from, to, written, headline, model, counts, ...o };
}

/** Tracked software, as Settings and the board show it. */
export const makeSoftware = (o: Partial<TrackedSoftware> = {}): TrackedSoftware => ({
  id: "1password",
  name: "1Password",
  kind: "app",
  version: "8.10.30",
  setVersion: "",
  foundVersion: "8.10.30",
  foundAt: "/Applications/1Password.app",
  scope: "computer",
  projects: [],
  covers: ["news", "feed", "nvd"],
  names: ["1Password", "AgileBits"],
  checked: NOW - 600,
  error: null,
  vulnerabilities: 0,
  support: null,
  latest: null,
  ...o,
});
