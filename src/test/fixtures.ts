/** Factories for test data. Each returns a complete, valid object; pass only what a test is about. */
import type { IntelItem } from "@/features/intel";
import type {
  TrackedSoftware,
  Advisory,
  Briefing,
  BriefingMeta,
  Changes,
  Coverage,
  Exposure,
  Finding,
  FixRun,
  Folder,
  ImageRow,
  NewsItem,
  PackageRow,
  Posture,
  Risk,
  Settings,
  Service,
  AttackPath,
  Endpoint,
  Snapshot,
  Source,
  Surface,
} from "@/shared/api";

/** A fixed "now" for tests that format times: 2026-12-18 10:00 UTC. */
export const NOW = Date.UTC(2026, 11, 18, 10) / 1000;

export const makeFolder = (o: Partial<Folder> = {}): Folder => ({
  id: "/work/shop",
  name: "shop",
  ownName: "shop",
  importance: "normal",
  checks: { codeScan: null, secretHistory: null, repoSettings: null, packageHealth: null },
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
  secretHistory: true,
  repoSettings: false,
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
  services: { watched: [], suggestions: [] },
  endpoints: [],
  attackPaths: [],
  histories: [],
  github: { login: null, method: null, error: null, deviceFlow: true },
  githubDevice: null,
  hasTrivy: false,
  hasOpengrep: false,
  writingSummary: false,
  summaryError: null,
  update: null,
  posture: { all: makePosture(), projects: [{ folderId: "/work/shop", ...makePosture() }] },
  ...o,
});

/** A project's posture: one act-now finding open for 10 days, a small supply chain, everything checked. */
export const makePosture = (o: { exposure?: Partial<Exposure>; surface?: Partial<Surface>; coverage?: Partial<Coverage> } = {}): Posture => ({
  exposure: {
    tiers: [
      { tier: "act", targetDays: 7, open: 1, overdue: 1, oldest: NOW - 10 * 86_400, oldestName: "lodash 4.17.20" },
      { tier: "used", targetDays: 30, open: 0, overdue: 0, oldest: 0, oldestName: "" },
      { tier: "indirect", targetDays: 90, open: 0, overdue: 0, oldest: 0, oldestName: "" },
    ],
    exploited: [],
    chance: 0.12,
    expected: 0.12,
    scored: 1,
    top: ["lodash 4.17.20", 0.12],
    fixed: [],
    since: NOW - 60 * 86_400,
    ...o.exposure,
  },
  surface: {
    packages: 120,
    direct: 20,
    indirect: 100,
    dev: 30,
    ecosystems: ["npm"],
    actions: 3,
    scripts: 2,
    npmDirect: 20,
    npmKnown: 10,
    maintainers: 14,
    singleMaintainer: 4,
    provenance: 3,
    libyears: 6.5,
    dated: 18,
    behind: 9,
    lagging: [{ name: "express", version: "4.17.1", latest: "5.1.0", years: 2.4 }],
    ...o.surface,
  },
  coverage: {
    packages: 123,
    checked: 123,
    unreadable: [],
    uncovered: [],
    failed: [],
    oldestCheck: NOW - 300,
    blind: ["Secrets are looked for in the files as they are now, not in the git history."],
    ...o.coverage,
  },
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

/** A watched service that works. */
export const makeService = (o: Partial<Service> = {}): Service => ({
  id: "github",
  name: "GitHub",
  url: "https://www.githubstatus.com",
  folderIds: [],
  feed: "",
  status: "ok",
  summary: "All Systems Operational",
  affected: [],
  incidents: [],
  maintenance: [],
  checked: NOW - 60,
  reached: NOW - 60,
  error: null,
  ...o,
});

/** One of your own web addresses that is up. */
export const makeEndpoint = (o: Partial<Endpoint> = {}): Endpoint => ({
  id: "https://shop.example/",
  name: "shop.example",
  url: "https://shop.example/",
  folderId: "/work/shop",
  expectStatus: 0,
  expectText: "",
  status: "ok",
  since: NOW - 86_400,
  checked: NOW - 60,
  fails: 0,
  latency: 120,
  error: null,
  certExpires: NOW + 60 * 86_400,
  audited: NOW - 3600,
  issues: [],
  ...o,
});

/** A way from the internet through a package to the host. */
export const makeAttackPath = (o: Partial<AttackPath> = {}): AttackPath => ({
  id: "/work/shop|path|package:lodash",
  folderId: "/work/shop",
  severity: "critical",
  title: "Into shop through lodash",
  steps: [
    { text: "Anyone can reach shop.example", link: "" },
    { text: "shop uses a vulnerable version of lodash", link: "package:/work/shop|npm|lodash" },
    { text: "The container runs as root", link: "risk:/work/shop|risk|infra:docker-root" },
  ],
  fix: "Update lodash to 4.17.21",
  fixLink: "package:/work/shop|npm|lodash",
  ...o,
});

/** Software a project tracks. */
export const makeSoftware = (o: Partial<TrackedSoftware> = {}): TrackedSoftware => ({
  id: "1password",
  folderId: "/work/shop",
  name: "1Password",
  kind: "app",
  version: "8.10.30",
  setVersion: "",
  foundVersion: "8.10.30",
  foundAt: "/Applications/1Password.app",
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
