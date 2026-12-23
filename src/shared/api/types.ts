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
  /** The name it has unless the user gave it another: its folder's, or `owner/name`. */
  ownName: string;
  importance: Importance;
  checks: ProjectChecks;
  path: string;
  lastScan: number;
  error: string | null;
  packageCount: number;
  unchecked: number;
  lockfiles: { path: string; ecosystem: string; packageCount: number; warning: string | null }[];
  uncovered: string[];
  /** Set when the project is a GitHub repository the app keeps a mirror of; `path` is then that mirror. */
  remote: Remote | null;
}

/** How much a project matters to the user. It decides the order of findings that are equally urgent. */
export type Importance = "critical" | "normal" | "low";

/** What a project says about its checks; null follows the general setting. Mirrors `model::Checks`. */
export interface ProjectChecks {
  codeScan: boolean | null;
  secretHistory: boolean | null;
  repoSettings: boolean | null;
  packageHealth: boolean | null;
}

/** The settings of one project; an empty name brings back its own. Mirrors `projects::ProjectInput`. */
export interface ProjectInput {
  name: string;
  importance: Importance;
  checks: ProjectChecks;
}

/** A GitHub repository monitored through a mirror. */
export interface Remote {
  /** `owner/name` */
  repo: string;
  branch: string;
  private: boolean;
  /** Commit the last check read. */
  head: string;
  /** When the mirror was last confirmed up to date. */
  fetched: number;
}

/** The GitHub sign-in. The token stays in the keychain. */
export interface GithubAccount {
  login: string | null;
  method: "gh" | "device" | "token" | null;
  /** Set when GitHub stopped accepting the sign-in. */
  error: string | null;
  /** This build can sign in through GitHub's device flow. */
  deviceFlow: boolean;
}

/** A device sign-in that waits for the code to be entered on GitHub. */
export interface DeviceSignIn {
  userCode: string;
  uri: string;
  expires: number;
  /** Why it ended without success. */
  error: string | null;
}

/** A repository the signed-in account can read. */
export interface RepoInfo {
  repo: string;
  private: boolean;
  defaultBranch: string;
  description: string;
  /** ISO date of the last push. */
  pushed: string;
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
  /** The reason it was set aside, while that holds. */
  dismissed: string | null;
  status: DismissStatus | null;
  /** When to look at a dismissed advisory again. */
  review: number | null;
  /** Why an earlier dismissal no longer holds. */
  reopened: string | null;
  /** Whether the code that imports the package names a function this advisory lists as affected. Null when the advisory lists none, or nothing imports the package. */
  reach: Reach | null;
}

/** Where the affected functions of an advisory appear in the importing code. */
export interface Reach {
  /** Names that were looked for. */
  symbols: string[];
  /** Lines that name one of them; empty when none was found. */
  calls: { path: string; line: number; symbol: string }[];
}

/** What a dismissal means, as it is exported to VEX documents. */
export type DismissStatus = "not_reachable" | "mitigated" | "wrong_match" | "accepted" | "planned" | "other";

/** How a finding is set aside. `reviewDays` of 0 means it is not looked at again. */
export interface Decision {
  reason: string;
  status: DismissStatus;
  reviewDays: number;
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
  /** How big the step to `fix` is; null without a fix or when it is not newer. */
  upgrade: Upgrade | null;
  unfixed: number;
  advisories: Finding[];
}

/** The step from the highest installed version to the fix. Mirrors `board::Upgrade`. */
export interface Upgrade {
  from: string;
  to: string;
  kind: "major" | "minor" | "patch";
  /** Semver allows it to break things: a new major, or any step before 1.0. */
  breaking: boolean;
  /** The package's latest version, when it is newer than the fix. */
  latest: string | null;
  /** Its release notes: the source repository's releases, or the registry page. */
  notes: string;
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
  /** "past": a malicious version was in a lockfile earlier. "uses": CISA lists it as exploited in tracked software. */
  status: "affected" | "installed" | "past" | "uses" | "none";
  folders: string[];
  /** Names of the tracked software it concerns. */
  products: string[];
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
  /**
   * What it names that concerns you. With `product`, `label` is tracked software and `finding` says that a CVE it
   * names affects the tracked version or is exploited in that product; otherwise `label` is a CVE (`finding`) or
   * an installed package.
   */
  mentions: { label: string; finding: boolean; folders: string[]; product?: boolean }[];
}

export interface Source {
  id: string;
  kind: "rss" | "x";
  name: string;
  target: string;
  enabled: boolean;
  lastFetch: number;
  error: string | null;
  /** The tracked software this source was added for; it goes when the software does. */
  product?: string | null;
}

export interface Settings {
  intervalMinutes: number;
  xIntervalMinutes: number;
  notifications: boolean;
  releaseDates: boolean;
  /** Ask deps.dev about direct dependencies: deprecations, releases and OpenSSF Scorecard. */
  packageHealth: boolean;
  codeScan: boolean;
  summaryProvider: "off" | "auto" | "apple" | "ollama";
  summaryModel: string;
  /** Time of day, in minutes after midnight, at which a briefing's 24 hours end. 360 is 06:00. */
  briefingMinute: number;
  /** Check the tools, extensions and stored credentials of this computer. */
  machine: boolean;
  /** Ask the extension marketplaces whether installed extensions are listed, and by whom. */
  extensionLookup: boolean;
  /** Ask GitHub Releases once a day whether there is a new version of the app. */
  updates: boolean;
  /** Ask the US National Vulnerability Database which CVEs affect the versions of tracked software. */
  nvd: boolean;
  /** Look for secrets in the commits of local folders, not only in the files as they are now. */
  secretHistory: boolean;
  /** Read the settings of the projects' GitHub repositories once a day. */
  repoSettings: boolean;
}

/** Which findings a prompt for a coding agent asks to fix: packages to act on now and critical or high risks, or everything open. */
export type PromptScope = "urgent" | "all";

/** A prompt that asks a coding agent to fix one project's open findings, as Markdown. */
export interface AgentPrompt {
  text: string;
  /** Vulnerable packages it covers. */
  packages: number;
  /** Other risks it covers. */
  risks: number;
}

/** A newer release of the app, found on GitHub. It carries no build: you update from a clone. */
export interface AppUpdate {
  version: string;
  /** The release notes, as Markdown. */
  notes: string;
  /** The release page on GitHub. */
  url: string;
}

export type RiskKind =
  | "secret"
  | "action"
  | "release"
  | "eol"
  | "script"
  | "mcp"
  | "credential"
  | "extension"
  | "exposure"
  | "lookalike"
  | "deprecated"
  | "unmaintained"
  | "maintainer"
  | "software"
  | "code"
  | "pipeline"
  | "infra"
  | "endpoint"
  | "repo"
  | "cooldown";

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
  review: number | null;
  reopened: string | null;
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
  /** Id of the briefing it belongs to. */
  briefing: string;
}

/** What a briefing counts, for its line in the list. */
export interface BriefingCounts {
  new: number;
  resolved: number;
  open: number;
  news: number;
}

/** A kept briefing without its sections. */
export interface BriefingMeta {
  /** The local date its period ends on, such as 2026-12-18. */
  id: string;
  from: number;
  to: number;
  written: number;
  headline: string;
  /** Which model wrote the narrative; empty when the app wrote everything. */
  model: string;
  counts: BriefingCounts;
}

export type BriefingLevel = "critical" | "high" | "moderate" | "low" | "note" | "good" | "unknown";

export interface BriefingItem {
  text: string;
  detail: string;
  /** The project's name; empty for news. */
  project: string;
  level: BriefingLevel;
  /** An address on the web, for news. */
  url: string;
  /** What the board opens: `package:<key>`, `risk:<key>` or `news:<id>`; empty for nothing. */
  link: string;
}

export interface BriefingSection {
  kind: "new" | "resolved" | "open" | "dependencies" | "fixes" | "news";
  title: string;
  items: BriefingItem[];
  /** Items left out to keep the section short. */
  more: number;
}

/** What happened in the 24 hours up to the set time of day. */
export interface Briefing extends BriefingMeta {
  points: { text: string; link: string }[];
  sections: BriefingSection[];
}

export interface SummaryModels {
  appleProblem: string | null;
  ollamaRunning: boolean;
  ollama: string[];
}

/** What the check of this computer found, in numbers. 0 `scanned` when it is turned off or has not run. */
export interface MachineSummary {
  scanned: number;
  tools: number;
  extensions: number;
  mcpServers: number;
  credentials: number;
}

/** How far back the lockfile history of a project reaches. */
export interface HistoryInfo {
  folderId: string;
  built: number;
  commits: number;
  since: number;
  error: string | null;
}

/** What to look for in the lockfile history. Dates are unix seconds. */
export interface ExposureQuery {
  name: string;
  /** Empty for any. */
  ecosystem: string;
  /** Empty for any version, "1.2.3, 1.2.4", or a range such as ">= 1.0, < 1.4.2". */
  versions: string;
  from: number | null;
  to: number | null;
}

/** One stretch of time a version was in a lockfile. */
export interface ExposureHit {
  folderId: string;
  ecosystem: string;
  name: string;
  version: string;
  lockfile: string;
  /** Commit time it arrived; 0 for a change not committed yet. */
  from: number;
  /** Commit time it left; 0 while it is still there. */
  until: number;
  script: boolean;
}

export interface ExposureAnswer {
  hits: ExposureHit[];
  searched: { folderId: string; commits: number; since: number; error: string | null }[];
}

export type ReportFormat = "cyclonedx" | "openvex";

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
  machine: MachineSummary;
  /** The software you use: what is tracked, what was found, and the catalog. */
  software: SoftwareView;
  services: ServicesView;
  /** Your own web addresses. */
  endpoints: Endpoint[];
  /** Possible ways into your projects, the most severe first. */
  attackPaths: AttackPath[];
  histories: HistoryInfo[];
  github: GithubAccount;
  /** A device sign-in to GitHub in progress. */
  githubDevice: DeviceSignIn | null;
  hasTrivy: boolean;
  hasOpengrep: boolean;
  writingSummary: boolean;
  summaryError: string | null;
  /** A newer release of the app than this one. */
  update: AppUpdate | null;
  /** How exposed the projects are, how big their supply chain is, and what the checks saw. Mirrors `posture::PostureView`. */
  posture: PostureView;
}

/** The security posture of all projects together and of each one. */
export interface PostureView {
  all: Posture;
  projects: ProjectPosture[];
}

/** The posture of one project. */
export interface ProjectPosture extends Posture {
  folderId: string;
}

/** The posture of a set of projects (README "Security posture"). */
export interface Posture {
  exposure: Exposure;
  surface: Surface;
  coverage: Coverage;
}

/** How long vulnerable packages stay open, and how fast they get fixed. */
export interface Exposure {
  /** Open findings per tier that has a target: Act now, used, indirect. */
  tiers: TierAge[];
  /** Open findings CISA lists as exploited, longest exposed first. */
  exploited: ExploitedExposure[];
  /** 0–1: the chance that at least one open finding is exploited in the next 30 days, from EPSS. */
  chance: number;
  /** How many open findings EPSS expects to be exploited in the next 30 days. */
  expected: number;
  /** Open findings that have an EPSS score. */
  scored: number;
  /** The open finding with the highest EPSS score: [name, score]. */
  top: [string, number] | null;
  /** Fixes of the last 90 days per tier. */
  fixed: TierFix[];
  /** When the app began to keep ages; older findings count from then. */
  since: number;
}

export interface TierAge {
  tier: Exclude<Tier, "dev" | "dismissed">;
  targetDays: number;
  open: number;
  overdue: number;
  /** When the oldest open one was first seen; 0 with none open. */
  oldest: number;
  oldestName: string;
}

export interface ExploitedExposure {
  key: string;
  folderId: string;
  name: string;
  /** The later of when CISA listed it and when the app first saw it open. */
  since: number;
}

export interface TierFix {
  tier: Exclude<Tier, "dev" | "dismissed">;
  fixed: number;
  medianDays: number;
  onTime: number;
}

/** What a set of projects installs and who stands behind it. */
export interface Surface {
  packages: number;
  direct: number;
  indirect: number;
  dev: number;
  ecosystems: string[];
  actions: number;
  scripts: number;
  npmDirect: number;
  /** Direct npm dependencies whose publisher the registry told. */
  npmKnown: number;
  maintainers: number;
  singleMaintainer: number;
  provenance: number;
  /** Years behind the latest releases, added up over the direct dependencies. */
  libyears: number;
  dated: number;
  behind: number;
  lagging: { name: string; version: string; latest: string; years: number }[];
}

/** How much the checks saw. */
export interface Coverage {
  packages: number;
  checked: number;
  /** [path, why] */
  unreadable: [string, string][];
  uncovered: string[];
  /** [project, error] */
  failed: [string, string][];
  oldestCheck: number;
  blind: string[];
}

/** What is checked for tracked software. */
export type SoftwareCheck = "news" | "cisa" | "feed" | "osv" | "nvd" | "support";

/** A piece of third-party software you track. Mirrors `software::ProductView`. */
export interface TrackedSoftware {
  id: string;
  /** The project it belongs to; empty while it is not connected to one. */
  folderId: string;
  name: string;
  kind: "app" | "tool" | "platform" | "service" | "custom";
  /** The version that is checked: the one set, else the one found on this computer. */
  version: string;
  setVersion: string;
  foundVersion: string;
  /** The app bundle or command it was found as. */
  foundAt: string;
  /** Projects whose files show they use it. */
  projects: string[];
  covers: SoftwareCheck[];
  /** The words it is recognised by in news. */
  names: string[];
  /** When its vulnerabilities were last looked up; 0 if never. */
  checked: number;
  error: string | null;
  vulnerabilities: number;
  /** "Support for 1.28 ended on 28 June 2025", when it ended or ends within 90 days. */
  support: string | null;
  /** A newer release of its line. */
  latest: string | null;
}

/** Software of the catalog found on this computer or in a project, not tracked yet. */
export interface SoftwareSuggestion {
  id: string;
  name: string;
  kind: TrackedSoftware["kind"];
  version: string;
  /** Where it was found on this computer; empty when it is not there or tracked somewhere. */
  place: string;
  /** Projects whose files show they use it and that do not track it. */
  projects: string[];
}

/** An entry of the software catalog. */
export interface CatalogProduct {
  id: string;
  name: string;
  kind: TrackedSoftware["kind"];
  names: string[];
}

/** What a status page reports; unknown when its answer can't be understood. */
export type ServiceStatus = "ok" | "minor" | "major" | "critical" | "maintenance" | "unknown";

/** An open incident or running maintenance on a status page. */
export interface ServiceEvent {
  name: string;
  url: string;
  /** How far it is, in the page's words, such as "investigating". */
  phase: string;
  started: number;
}

/** A service whose status page is watched. Mirrors `model::Service`. */
export interface Service {
  id: string;
  name: string;
  /** The status page's address. */
  url: string;
  /** The projects that rely on it; empty for a service that concerns none in particular. */
  folderIds: string[];
  /** Where an UptimeRobot page lists its monitors; empty for other pages. */
  feed: string;
  status: ServiceStatus;
  /** The page's own words, such as "All Systems Operational". */
  summary: string;
  /** Names of the parts that do not work as they should. */
  affected: string[];
  incidents: ServiceEvent[];
  /** Maintenance going on right now. */
  maintenance: ServiceEvent[];
  /** When the page was last asked. */
  checked: number;
  /** When the page last answered; `status` is from then. */
  reached: number;
  /** Why the page could not be read the last time. */
  error: string | null;
}

/** The watched services, and common ones that can be added. Mirrors `services::ServicesView`. */
export interface ServicesView {
  watched: Service[];
  suggestions: { name: string; url: string }[];
}

/** Something in an endpoint's setup that gives an attacker a hold. Mirrors `model::EndpointIssue`. */
export interface EndpointIssue {
  rule: string;
  what: string;
}

/** One of your own web addresses. Mirrors `model::Endpoint`. */
export interface Endpoint {
  id: string;
  name: string;
  url: string;
  /** The project it belongs to. */
  folderId: string;
  /** The status a good answer has; 0 for any success or redirect. */
  expectStatus: number;
  /** Text a good answer contains; empty for any. */
  expectText: string;
  /** Empty until it was asked for the first time. */
  status: "ok" | "down" | "";
  /** When `status` last changed. */
  since: number;
  checked: number;
  /** Failed requests in a row. */
  fails: number;
  /** Time to the last answer, in milliseconds. */
  latency: number;
  /** What was wrong the last time. */
  error: string | null;
  /** When the certificate ends; 0 without one. */
  certExpires: number;
  /** When its setup was last looked at. */
  audited: number;
  issues: EndpointIssue[];
}

/** What is needed to watch an address. Mirrors `endpoints::Input`. */
export interface EndpointInput {
  url: string;
  folderId: string;
  /** Empty for the host's name. */
  name: string;
  expectStatus: number;
  expectText: string;
  /** You confirmed that the address is yours to check. */
  own: boolean;
}

/** One step of an attack path; `link` is `package:<key>`, `risk:<key>` or empty. */
export interface AttackStep {
  text: string;
  link: string;
}

/** A possible way into a project, made of several findings. Mirrors `paths::AttackPath`. */
export interface AttackPath {
  id: string;
  folderId: string;
  severity: "critical" | "high" | "moderate";
  title: string;
  steps: AttackStep[];
  /** The one change that breaks it. */
  fix: string;
  fixLink: string;
}

export interface SoftwareView {
  products: TrackedSoftware[];
  suggestions: SoftwareSuggestion[];
  catalog: CatalogProduct[];
}

/** What to track: an entry of the catalog, or software of your own by name. Mirrors `software::TrackInput`. */
export interface TrackSoftware {
  /** The project that uses it. */
  folderId: string;
  /** A catalog id; empty for software of your own. */
  catalog: string;
  name: string;
  /** More words that name it in news, for software of your own. */
  names: string[];
  version: string;
}

/** One installed package, for the exposure globe and the dependency rings. */
export interface InstalledPackage {
  ecosystem: string;
  name: string;
  version: string;
  /** Declared by the project itself. */
  direct: boolean;
  /** Only needed to develop or build the project. */
  dev: boolean;
  /** The project's code imports it. */
  imported: boolean;
  /**
   * The shortest chain of packages that pulls it in, from one the project declares down to its parent. Empty for a
   * direct package, and where the lockfile has no dependency graph.
   */
  via: string[];
}

/** How many vulnerable packages a project had open, day by day, worked back from the event log. */
export interface Trend {
  folderId: string;
  /** One count per day, oldest first; the last is now. */
  counts: number[];
}

/** A project's threat level from one check on, until the next point. Mirrors `levels::LevelPoint`. */
export interface LevelPoint {
  at: number;
  level: "severe" | "elevated" | "guarded" | "clear";
  /** The reason for the level, as the gauge writes it. */
  why: string;
  /** Open vulnerable packages to act on now. */
  act: number;
  critical: number;
  high: number;
  moderate: number;
  /** Low and unknown. */
  low: number;
}

/** A project's recorded threat levels, oldest first: a point is kept whenever the level or the counts change. */
export interface LevelHistory {
  folderId: string;
  points: LevelPoint[];
}

/** What one project, or this computer, has installed: direct packages first, then by name. */
export interface Inventory {
  folderId: string;
  packages: InstalledPackage[];
}
