//! Everything that is persisted or sent to the UI.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};

pub fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

pub fn now_millis() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// `ecosystem|name|version`, the unit we ask OSV about.
pub fn pkg_key(ecosystem: &str, name: &str, version: &str) -> String {
    format!("{ecosystem}|{name}|{version}")
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    pub folders: Vec<Folder>,
    /// OSV result per `pkg_key`. A package missing here has not been checked yet.
    pub matches: HashMap<String, Vec<String>>,
    pub vulns: HashMap<String, Vuln>,
    pub kev: HashMap<String, Kev>,
    pub epss: HashMap<String, f32>,
    pub advisories: Vec<Advisory>,
    pub sources: Vec<Source>,
    pub news: Vec<NewsItem>,
    /// `folder|ecosystem|name|advisory` or `folder|risk|id` -> the decision to set it aside
    pub dismissed: BTreeMap<String, Dismissal>,
    /// Urgent findings the user has already been notified about.
    pub notified: BTreeSet<String>,
    pub settings: Settings,
    pub last_check: i64,
    pub last_x_check: i64,
    pub errors: Vec<String>,
    pub seeded: bool,
    /// Built-in sources this installation has already been given, so removed ones stay removed.
    pub offered: BTreeSet<String>,
    /// `pkg_key` -> release time. 1 means the registry doesn't know it.
    pub releases: HashMap<String, i64>,
    /// endoflife.date product -> release cycles
    pub cycles: HashMap<String, Vec<Cycle>>,
    pub last_cycles: i64,
    /// Image reference -> result of the last Trivy run.
    pub image_scans: HashMap<String, ImageScan>,
    /// What was open when the user last marked the board as seen.
    pub seen: Option<Seen>,
    pub fixes: Vec<FixRun>,
    /// The narrative of the latest briefing, for the overview. The briefings themselves are kept in their own file.
    pub summary: Option<Summary>,
    /// Changes to findings, logged by every check, that briefings are written from.
    pub events: Vec<crate::briefing::Event>,
    /// What was open after the last check, to compare the next one with. None before the first.
    pub open: Option<BTreeMap<String, SeenItem>>,
    /// Tools, editor extensions, MCP servers and stored credentials of this computer.
    pub machine: Machine,
    /// Folder id -> versions its lockfiles held over the git history.
    pub history: HashMap<String, History>,
    /// `ecosystem|name` -> what deps.dev says about the package (`health::Health`).
    pub health: HashMap<String, crate::health::Health>,
    /// Folder id -> its threat level over time, oldest first.
    pub levels: BTreeMap<String, Vec<crate::levels::LevelPoint>>,
    /// `folder|ecosystem|name|advisory` -> whether the files that import the package name an affected function.
    pub reach: HashMap<String, Reach>,
    /// `pkg_key` of versions that left a lockfile recently -> ids of OSV's malicious package reports for them.
    pub past_matches: HashMap<String, Vec<String>>,
    /// Details of those reports.
    pub past_vulns: HashMap<String, Vuln>,
    /// `marketplace|extension id` -> what the marketplace says about it.
    pub listings: HashMap<String, Listing>,
    pub github: Option<GithubAccount>,
}

/// A GitHub repository the app keeps a mirror of.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Remote {
    /// `owner/name`
    pub repo: String,
    pub branch: String,
    pub private: bool,
    /// Commit the mirror is at.
    pub head: String,
    /// Answer tag of the last branch lookup, so an unchanged branch costs nothing.
    pub etag: String,
    /// When the mirror was last brought up to date.
    pub fetched: i64,
}

/// The GitHub account the app signed in with. The token itself is in the keychain.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct GithubAccount {
    pub login: String,
    /// gh | device | token
    pub method: String,
    /// Set when GitHub stopped accepting the token.
    pub error: Option<String>,
}

/// Where the affected functions of an advisory appear in the code that imports the package.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Reach {
    /// Names that were looked for.
    pub symbols: Vec<String>,
    /// Lines that name one of them. Empty means none was found.
    pub calls: Vec<Call>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Call {
    pub path: String,
    pub line: usize,
    pub symbol: String,
}

/// An editor extension as its marketplace lists it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Listing {
    pub checked: i64,
    /// False when the marketplace does not know it: taken down, or installed from a file.
    pub found: bool,
    pub verified: bool,
    pub installs: u64,
}

/// Id that findings about this computer, rather than a project, carry as their folder.
pub const MACHINE: &str = "this-computer";

impl State {
    /// This computer as a folder, so its tools are ranked like a project's packages.
    pub fn machine_folder(&self) -> Option<Folder> {
        (self.settings.machine && self.machine.scanned > 0).then(|| Folder {
            id: MACHINE.into(),
            name: "This computer".into(),
            last_scan: self.machine.scanned,
            scan: Scan { packages: self.machine.packages.clone(), ..Default::default() },
            baselined: self.machine.baselined,
            ..Default::default()
        })
    }
}

/// Why a finding was set aside, and what would bring it back.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(from = "DismissalWire")]
pub struct Dismissal {
    /// not_reachable | mitigated | wrong_match | accepted | planned | other
    pub status: String,
    /// The words the user chose.
    pub reason: String,
    pub at: i64,
    /// When to look at it again; 0 for never.
    pub review: i64,
    /// What was true when it was dismissed. None for dismissals saved before this was recorded.
    pub basis: Option<Basis>,
}

/// The facts a dismissal relied on. When one of them gets worse the finding opens again.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Basis {
    pub imported: bool,
    /// An affected function was named in the code.
    pub called: bool,
    pub kev: bool,
    pub epss: Option<f32>,
}

/// Older versions saved only the reason.
#[derive(Deserialize)]
#[serde(untagged)]
enum DismissalWire {
    Full {
        #[serde(default)]
        status: String,
        #[serde(default)]
        reason: String,
        #[serde(default)]
        at: i64,
        #[serde(default)]
        review: i64,
        #[serde(default)]
        basis: Option<Basis>,
    },
    Reason(String),
}

impl From<DismissalWire> for Dismissal {
    fn from(w: DismissalWire) -> Self {
        match w {
            DismissalWire::Full { status, reason, at, review, basis } => Self { status, reason, at, review, basis },
            DismissalWire::Reason(reason) => Self { status: status_of(&reason).into(), reason, ..Default::default() },
        }
    }
}

/// The status behind the reasons earlier versions offered.
fn status_of(reason: &str) -> &'static str {
    match reason {
        "Our code doesn't reach it" => "not_reachable",
        "Already mitigated" => "mitigated",
        "Wrong match" | "Not a real secret" => "wrong_match",
        "Accepted risk" | "We trust the publisher" | "Meant to be public" | "Support bought separately" => "accepted",
        "Upgrade is planned" => "planned",
        _ => "other",
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Machine {
    pub scanned: i64,
    /// False until its tools were checked once, so the first check does not notify.
    pub baselined: bool,
    /// Globally installed command line tools, and MCP servers pinned to a version.
    pub packages: Vec<Installed>,
    pub credentials: Vec<Credential>,
    pub extensions: Vec<Extension>,
    pub mcp: Vec<McpServer>,
}

/// A credential stored in a plain file. Never holds the value.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Credential {
    /// What it is, for example "npm token".
    pub kind: String,
    /// critical | high | moderate | low
    pub severity: String,
    /// `~/.npmrc`
    pub path: String,
    pub line: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Extension {
    /// `publisher.name`
    pub id: String,
    pub version: String,
    /// VS Code, Cursor, ...
    pub editor: String,
    pub path: String,
    /// When this version arrived on the computer.
    pub installed: i64,
}

/// An MCP server an AI tool starts or connects to. The command line itself is not kept, as it can hold keys.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct McpServer {
    pub name: String,
    /// Config file, `~/.cursor/mcp.json` or relative to the folder.
    pub path: String,
    /// npx, uvx, docker, ... Empty for remote servers.
    pub launcher: String,
    /// What the launcher fetches: an npm or PyPI package, or an image.
    pub package: String,
    /// Exact version or digest, if pinned.
    pub version: Option<String>,
    /// Remote servers only.
    pub url: String,
    /// Kinds of keys written into the config, such as "GitHub token".
    pub secrets: Vec<String>,
}

/// Which versions the lockfiles of a folder held, as far back as git remembers.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct History {
    /// HEAD and lockfiles it was built from; when they change it is built again.
    pub key: String,
    pub built: i64,
    /// Lockfile changes read.
    pub commits: usize,
    /// Time of the oldest change read.
    pub since: i64,
    /// Why there is no history, such as a folder outside git.
    pub error: Option<String>,
    /// `ecosystem|normal name` -> when each version was in a lockfile
    pub spans: HashMap<String, Vec<Span>>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Span {
    #[serde(rename = "v")]
    pub version: String,
    #[serde(rename = "l")]
    pub lockfile: String,
    /// Commit time of the change that added it.
    #[serde(rename = "f")]
    pub from: i64,
    /// Commit time of the change that removed it; 0 while it is still installed.
    #[serde(rename = "u")]
    pub until: i64,
    /// The lockfile said it runs a script on install.
    #[serde(rename = "s", skip_serializing_if = "std::ops::Not::not")]
    pub script: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub interval_minutes: i64,
    pub x_interval_minutes: i64,
    pub notifications: bool,
    /// Ask the public registries when installed versions were released.
    pub release_dates: bool,
    /// Ask deps.dev about direct dependencies: deprecations, releases and OpenSSF Scorecard.
    pub package_health: bool,
    /// off | auto | apple | ollama. All of them run on this computer.
    pub summary_provider: String,
    /// Ollama model; empty picks the first local one.
    pub summary_model: String,
    /// Local time of day, in minutes after midnight, at which a briefing's 24 hours end. 360 is 06:00.
    pub briefing_minute: u32,
    /// Check the tools, extensions and stored credentials of this computer.
    pub machine: bool,
    /// Ask the extension marketplaces whether installed extensions are listed, and by whom.
    pub extension_lookup: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            interval_minutes: 60,
            x_interval_minutes: 180,
            notifications: true,
            release_dates: true,
            package_health: true,
            summary_provider: "auto".into(),
            summary_model: String::new(),
            briefing_minute: 6 * 60,
            machine: true,
            extension_lookup: false,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Folder {
    pub id: String,
    pub name: String,
    /// The folder on disk; for a GitHub repository, its mirror in the app's data folder.
    pub path: String,
    /// Set when the folder is a mirror of a GitHub repository.
    pub remote: Option<Remote>,
    pub last_scan: i64,
    pub error: Option<String>,
    pub scan: Scan,
    /// False until the first complete check, so a new folder does not trigger a notification burst.
    pub baselined: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Scan {
    pub lockfiles: Vec<Lockfile>,
    pub packages: Vec<Installed>,
    /// `ecosystem|name` -> places that import it
    pub imports: HashMap<String, Vec<Import>>,
    /// Manifests whose dependencies could not be resolved because no readable lockfile covers them.
    pub uncovered: Vec<String>,
    pub threats: Threats,
}

/// Risks that don't come from a vulnerability database, as found in the files of a folder.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Threats {
    pub actions: Vec<ActionUse>,
    pub images: Vec<ImageUse>,
    pub runtimes: Vec<Runtime>,
    pub secrets: Vec<Secret>,
    pub scripts: Vec<Script>,
    /// MCP servers configured for this project.
    pub mcp: Vec<McpServer>,
    /// Account the folder's own repository belongs to.
    pub owner: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct ActionUse {
    /// `owner/repo`
    pub name: String,
    pub reference: String,
    /// Version, if the reference or the comment behind a commit tells it.
    pub version: Option<String>,
    pub path: String,
    pub line: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct ImageUse {
    pub image: String,
    pub path: String,
    pub line: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Runtime {
    /// Product id at endoflife.date
    pub product: String,
    pub version: String,
    pub path: String,
    pub line: usize,
}

/// Never holds the secret itself.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Secret {
    pub rule: String,
    /// First characters only, to recognise it.
    pub hint: String,
    /// One-way fingerprint, so a dismissal follows the secret and not the line.
    pub fingerprint: String,
    pub path: String,
    pub line: usize,
    pub test: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Script {
    pub name: String,
    pub version: String,
    /// Empty when only the lockfile says that there is a script.
    pub command: String,
    pub lockfile: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Cycle {
    pub cycle: String,
    pub codename: String,
    /// Date, `past`, or empty while no end is known.
    pub eol: String,
    pub latest: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ImageScan {
    pub at: i64,
    pub running: bool,
    pub error: Option<String>,
    pub critical: usize,
    pub high: usize,
    pub other: usize,
    pub fixable: usize,
    pub top: Vec<ImageVuln>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ImageVuln {
    pub id: String,
    pub package: String,
    pub installed: String,
    pub fixed: String,
    pub severity: String,
    pub title: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Seen {
    pub at: i64,
    pub items: BTreeMap<String, SeenItem>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SeenItem {
    pub folder_id: String,
    pub title: String,
    pub detail: String,
    /// 0 is most urgent.
    pub rank: u8,
    /// File it was found in; tells "fixed" from "can't be read right now".
    pub path: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FixRun {
    pub id: String,
    pub target: String,
    pub folder_id: String,
    pub title: String,
    pub branch: String,
    /// running | done | passed | failed | error
    pub status: String,
    pub message: String,
    pub log: String,
    pub started: i64,
    pub finished: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Summary {
    pub at: i64,
    pub headline: String,
    pub points: Vec<SummaryPoint>,
    /// For example `Apple Intelligence` or the name of an Ollama model.
    pub model: String,
    /// Id of the briefing it belongs to, which is the date its period ends on.
    pub briefing: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SummaryPoint {
    pub text: String,
    /// What the UI opens: `package:<key>`, `risk:<key>`, `news:<id>`
    pub link: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lockfile {
    pub path: String,
    pub ecosystem: String,
    pub package_count: usize,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Installed {
    pub ecosystem: String,
    pub name: String,
    pub version: String,
    pub direct: bool,
    pub dev: bool,
    pub lockfile: String,
    /// The shortest chain of packages that pulls it in (`lockfiles::Pkg::via`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub via: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Import {
    pub path: String,
    pub line: usize,
    pub test: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Vuln {
    pub id: String,
    pub modified: String,
    pub published: String,
    pub aliases: Vec<String>,
    pub summary: String,
    /// critical | high | moderate | low | unknown
    pub severity: String,
    pub score: Option<f32>,
    pub malware: bool,
    pub affected: Vec<Affected>,
    /// Version of the parser that read it; older records are loaded again.
    pub parsed: u8,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Affected {
    pub ecosystem: String,
    pub name: String,
    /// (introduced, fixed)
    pub ranges: Vec<(String, Option<String>)>,
    /// Ranges known by their last affected version instead of a fix: (introduced, last)
    pub closed: Vec<(String, String)>,
    /// RustSec notices such as "unmaintained" that are not vulnerabilities.
    pub informational: bool,
    /// Affected functions, where the database names them: (Go import path or empty, symbol).
    pub symbols: Vec<(String, String)>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Kev {
    pub name: String,
    pub description: String,
    pub added: String,
    pub ransomware: bool,
}

/// An entry of the worldwide advisory stream.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Advisory {
    pub id: String,
    pub cve: Option<String>,
    pub summary: String,
    pub description: String,
    pub severity: String,
    /// reviewed | malware | exploited
    pub kind: String,
    pub published: String,
    pub url: String,
    pub packages: Vec<AdvisoryPackage>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct AdvisoryPackage {
    pub ecosystem: String,
    pub name: String,
    pub range: String,
    pub fixed: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Source {
    pub id: String,
    /// rss | x
    pub kind: String,
    pub name: String,
    /// Feed URL, or the search query for X.
    pub target: String,
    pub enabled: bool,
    pub last_fetch: i64,
    pub error: Option<String>,
    pub since_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NewsItem {
    pub id: String,
    pub source_id: String,
    pub title: String,
    pub summary: String,
    pub url: String,
    pub published: i64,
    pub cves: Vec<String>,
    /// Reports with the same value are about the same event.
    pub group: String,
}
