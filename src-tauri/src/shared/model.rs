//! Everything that is persisted or sent to the UI.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// The current time in seconds since 1970, UTC.
pub fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

/// The current time in milliseconds since 1970, UTC.
pub fn now_millis() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// `ecosystem|name|version`, the unit we ask OSV about.
pub fn pkg_key(ecosystem: &str, name: &str, version: &str) -> String {
    format!("{ecosystem}|{name}|{version}")
}

/// Everything the app keeps between runs, saved as one JSON file.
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
    /// The newest version of the app the user was notified about, so each release is announced once.
    pub notified_release: String,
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
    /// Opengrep's last run on each folder. Kept in a file of its own (`store::parts`).
    #[serde(skip)]
    pub code_scans: Part<HashMap<String, CodeScan>>,
    /// What was open when the user last marked the board as seen.
    pub seen: Option<Seen>,
    pub fixes: Vec<FixRun>,
    /// The narrative of the latest briefing, for the overview. The briefings themselves are kept in their own file.
    pub summary: Option<Summary>,
    /// Changes to findings, logged by every check, that briefings are written from.
    pub events: Vec<Event>,
    /// What was open after the last check, to compare the next one with. None before the first.
    pub open: Option<BTreeMap<String, SeenItem>>,
    /// Tools, editor extensions, MCP servers and stored credentials of this computer.
    pub machine: Machine,
    /// Folder id -> versions its lockfiles held over the git history. Kept in a file of its own (`store::parts`).
    #[serde(skip)]
    pub history: Part<HashMap<String, History>>,
    /// `ecosystem|name` -> what deps.dev says about the package (`health::Health`).
    pub health: HashMap<String, Health>,
    /// `pkg_key` of installed npm versions and the versions before them -> who published them. Never changes.
    pub publishers: HashMap<String, Publisher>,
    /// Folder id -> its threat level over time, oldest first.
    pub levels: BTreeMap<String, Vec<LevelPoint>>,
    /// `folder|ecosystem|name|advisory` -> whether the files that import the package name an affected function.
    pub reach: HashMap<String, Reach>,
    /// `pkg_key` of versions that left a lockfile recently -> ids of OSV's malicious package reports for them.
    pub past_matches: HashMap<String, Vec<String>>,
    /// Details of those reports.
    pub past_vulns: HashMap<String, Vuln>,
    /// `marketplace|extension id` -> what the marketplace says about it.
    pub listings: HashMap<String, Listing>,
    pub github: Option<GithubAccount>,
    /// Third-party software the user tracks: apps, tools, platforms and services outside the lockfiles.
    pub products: Vec<Product>,
    /// `id@version` of tracked software -> what the vulnerability databases said about it at the last lookup. Projects
    /// that use the same version share the answer.
    pub product_checks: HashMap<String, ProductCheck>,
    /// Software of the catalog found on this computer at the last check, tracked or not.
    pub found: Vec<FoundProduct>,
    /// Catalog ids the user does not want suggested again.
    pub ignored_products: BTreeSet<String>,
    /// Services whose status page is watched, such as GitHub or Jira.
    pub services: Vec<Service>,
    /// The user's own web addresses, checked for being up and safely set up (README "Your endpoints").
    pub endpoints: Vec<Endpoint>,
    /// Folder id -> secrets found in its git history (README "Secrets in the git history").
    pub past_secrets: BTreeMap<String, PastSecrets>,
    /// Folder id -> what its GitHub repository's settings leave open (README "Repository settings").
    pub repo_settings: BTreeMap<String, RepoSettings>,
    /// Open vulnerable packages by row key, with when each was first seen open (README "Security posture").
    pub opened: BTreeMap<String, Opened>,
    /// Vulnerable packages that were fixed, for the time it took; kept for 400 days.
    pub closed: Vec<Closed>,
    /// When the app started keeping `opened` and `closed`; ages before it are not known.
    pub tracked_since: i64,
}

/// A service whose status page is watched, with what the page said last (`features::services`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Service {
    /// The status page's own id.
    pub id: String,
    pub name: String,
    /// The status page's address.
    pub url: String,
    /// The projects that rely on it; none for a service that concerns no project in particular.
    pub folder_ids: Vec<String>,
    /// Where an UptimeRobot page lists its monitors; empty for pages with the summary most of them share.
    pub feed: String,
    /// ok, minor, major, critical, maintenance or unknown
    pub status: String,
    /// The page's own words, such as "All Systems Operational".
    pub summary: String,
    /// Names of the parts that do not work as they should.
    pub affected: Vec<String>,
    /// Incidents that are not resolved yet.
    pub incidents: Vec<ServiceEvent>,
    /// Maintenance going on right now.
    pub maintenance: Vec<ServiceEvent>,
    /// When the page was last asked.
    pub checked: i64,
    /// When the page last answered; `status` is from then.
    pub reached: i64,
    /// Why the page could not be read the last time.
    pub error: Option<String>,
}

/// One of the user's own web addresses, with what the last checks found (`features::endpoints`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Endpoint {
    /// The address, which is also its id.
    pub id: String,
    pub name: String,
    pub url: String,
    /// The project it belongs to.
    pub folder_id: String,
    /// The status it has to answer with; 0 for any success or redirect.
    pub expect_status: u16,
    /// Text its page has to contain; empty for any.
    pub expect_text: String,
    /// ok, down, or empty before the first check
    pub status: String,
    /// When it changed to this status.
    pub since: i64,
    pub checked: i64,
    /// Failed checks in a row. It counts as down from the second on.
    pub fails: u32,
    /// How long the last answer took, in milliseconds.
    pub latency: u64,
    /// Why the last check failed.
    pub error: Option<String>,
    /// When its TLS certificate ends; 0 while not known.
    pub cert_expires: i64,
    /// When its setup was last looked at.
    pub audited: i64,
    pub issues: Vec<EndpointIssue>,
}

/// Something about an endpoint's setup that helps an attacker.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct EndpointIssue {
    /// git | env | actuator | server-status | pprof | phpinfo | source-map | headers | cookie | cors | http | takeover
    pub rule: String,
    /// What was found: a path, a header or a cookie's name. Never a value.
    pub what: String,
}

/// Secrets found in the git history of a folder.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PastSecrets {
    /// Tips of the branches that were read; only newer commits are read next time.
    pub tips: Vec<String>,
    pub scanned: i64,
    pub secrets: Vec<PastSecret>,
    /// Why the history was not read, or not all of it.
    pub error: Option<String>,
}

/// A secret that a commit added. Never holds the secret itself.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PastSecret {
    pub secret: Secret,
    pub commit: String,
    pub at: i64,
}

/// What the settings of a GitHub repository leave open.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct RepoSettings {
    pub checked: i64,
    /// `owner/name`
    pub repo: String,
    /// (rule, what was found)
    pub issues: Vec<(String, String)>,
    /// Settings the sign-in may not read.
    pub unread: Vec<String>,
    pub error: Option<String>,
}

/// An open incident or running maintenance on a status page.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ServiceEvent {
    pub name: String,
    pub url: String,
    /// How far it is, in the page's words: investigating, identified, monitoring, in progress.
    pub phase: String,
    pub started: i64,
}

/// A vulnerable package that is open, since when, and the most urgent tier it reached.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Opened {
    pub at: i64,
    pub folder_id: String,
    /// 0 act, 1 used, 2 indirect, 3 dev
    pub tier: u8,
    /// The lockfile that held it, to tell a fix from a lockfile that can't be read.
    pub path: String,
}

/// A vulnerable package that was fixed: open from `opened` until `closed`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Closed {
    pub key: String,
    pub folder_id: String,
    /// The most urgent tier it reached while open: 0 act, 1 used, 2 indirect, 3 dev
    pub tier: u8,
    pub opened: i64,
    pub closed: i64,
}

/// A large part of the state that is saved in a file of its own, and written only after it was changed. Reading
/// it goes through `Deref`; any mutable access marks it as changed.
#[derive(Debug, Clone, Default)]
pub struct Part<T> {
    value: T,
    changed: bool,
}

impl<T> Part<T> {
    /// Marks the part as changed, so the next save writes it.
    pub fn touch(&mut self) {
        self.changed = true;
    }

    /// Whether it changed since the last call, which resets the mark.
    pub fn take_changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }
}

impl<T> From<T> for Part<T> {
    fn from(value: T) -> Self {
        Self { value, changed: false }
    }
}

impl<T> std::ops::Deref for Part<T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.value
    }
}

impl<T> std::ops::DerefMut for Part<T> {
    fn deref_mut(&mut self) -> &mut T {
        self.changed = true;
        &mut self.value
    }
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

/// A place in the code that calls a function an advisory names.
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

/// Id that findings about tracked software carry as their folder while it is not connected to a project.
pub const SOFTWARE: &str = "your-software";

/// A piece of third-party software a project uses. The same product can be tracked in several projects, each with
/// its own version.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Product {
    /// The catalog id, or `custom:` and a slug of the name.
    pub id: String,
    /// The project it belongs to; empty for software tracked before projects had their own, until it is connected.
    pub folder_id: String,
    pub name: String,
    /// Words news has to use to be about it. Catalog entries bring their own; these are the user's.
    pub names: Vec<String>,
    /// The version the user set; empty to use the one found on this computer.
    pub version: String,
    pub added: i64,
}

/// What the vulnerability databases said about one tracked product at one version.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProductCheck {
    pub checked: i64,
    pub version: String,
    pub vulns: Vec<ProductVuln>,
    /// Why the last lookup failed; the earlier answer is kept.
    pub error: Option<String>,
}

/// A vulnerability that affects the tracked version of a product.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProductVuln {
    pub id: String,
    pub cve: Option<String>,
    pub summary: String,
    /// critical | high | moderate | low | unknown
    pub severity: String,
    pub score: Option<f32>,
    /// The first version that fixes it, when the database says.
    pub fixed: Option<String>,
    pub published: String,
    pub url: String,
    /// osv | nvd
    pub source: String,
}

/// Software of the catalog found on this computer.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FoundProduct {
    pub id: String,
    pub version: String,
    /// Where it was found: an app bundle or a command.
    pub place: String,
}

/// Software of the catalog that a project's files show it uses.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProductUse {
    pub id: String,
    pub path: String,
}

impl State {
    /// The tracked software without a project as a folder, so its risks are listed and ranked like a project's.
    pub fn software_folder(&self) -> Option<Folder> {
        self.products.iter().any(|p| p.folder_id.is_empty()).then(|| Folder {
            id: SOFTWARE.into(),
            name: "Your software".into(),
            baselined: true,
            ..Default::default()
        })
    }

    /// The name of a folder, of this computer or of the tracked software; empty if it is gone.
    pub fn folder_name(&self, id: &str) -> String {
        match id {
            MACHINE => "This computer".into(),
            SOFTWARE => "Your software".into(),
            _ => self.folders.iter().find(|f| f.id == id).map_or(String::new(), |f| f.name.clone()),
        }
    }

    /// How much a project matters to the user; normal for anything that is no project.
    pub fn importance(&self, id: &str) -> Importance {
        self.folders.iter().find(|f| f.id == id).map_or(Importance::Normal, |f| f.importance)
    }

    /// Whether a check runs for a project: what the project says, else the general setting.
    pub fn checks(&self, f: &Folder, check: Check) -> bool {
        let (own, general) = match check {
            Check::Code => (f.checks.code_scan, self.settings.code_scan),
            Check::SecretHistory => (f.checks.secret_history, self.settings.secret_history),
            Check::RepoSettings => (f.checks.repo_settings, self.settings.repo_settings),
            Check::PackageHealth => (f.checks.package_health, self.settings.package_health),
        };
        own.unwrap_or(general)
    }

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

/// What the check of this computer found.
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

/// An installed editor extension.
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

/// A time a version was in a lockfile, read from the git history.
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

/// What the user chose in Settings.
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
    /// Check the projects' own code for risky patterns, with Opengrep too when it is installed.
    pub code_scan: bool,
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
    /// Ask GitHub Releases once a day whether there is a new version of the app.
    pub updates: bool,
    /// Ask the US National Vulnerability Database which CVEs affect the versions of tracked software.
    pub nvd: bool,
    /// Look for secrets in the git history of local folders.
    pub secret_history: bool,
    /// Ask GitHub about the settings of the projects' repositories: branch protection, tokens, keys, collaborators.
    pub repo_settings: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            interval_minutes: 60,
            x_interval_minutes: 180,
            notifications: true,
            release_dates: true,
            package_health: true,
            code_scan: true,
            summary_provider: "auto".into(),
            summary_model: String::new(),
            briefing_minute: 6 * 60,
            machine: true,
            extension_lookup: false,
            updates: true,
            nvd: false,
            secret_history: true,
            repo_settings: false,
        }
    }
}

/// A monitored project: a local folder, or the mirror of a GitHub repository.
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
    /// How much it matters to the user, which decides the order of findings that are equally urgent.
    pub importance: Importance,
    /// Checks the user turned on or off for this project only.
    pub checks: Checks,
}

impl Folder {
    /// The name it has unless the user gave it another: its folder's, or `owner/name` on GitHub.
    pub fn own_name(&self) -> String {
        match &self.remote {
            Some(r) => r.repo.clone(),
            None => std::path::Path::new(&self.path).file_name().map_or(self.path.clone(), |n| n.to_string_lossy().into_owned()),
        }
    }
}

/// How much a project matters to the user, most first.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Importance {
    Critical,
    #[default]
    Normal,
    Low,
}

/// A check that can be turned on or off for one project.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Check {
    /// Risky patterns in the project's own code.
    Code,
    /// Secrets in the git history.
    SecretHistory,
    /// The settings of its repository on GitHub.
    RepoSettings,
    /// Deprecations, maintainers and provenance of its packages.
    PackageHealth,
}

/// What a project says about its checks; None follows the general setting.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Checks {
    pub code_scan: Option<bool>,
    pub secret_history: Option<bool>,
    pub repo_settings: Option<bool>,
    pub package_health: Option<bool>,
}

/// What the last scan of a folder found.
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
    /// Lines the app's own code rules flagged.
    pub code: Vec<CodeIssue>,
    /// Account the folder's own repository belongs to.
    pub owner: String,
    /// Software of the catalog the folder's files show it uses, such as Kubernetes manifests or Terraform providers.
    pub products: Vec<ProductUse>,
    /// Unsafe patterns in GitHub workflows: pull request code run with secrets, script injection, broad tokens.
    pub pipeline: Vec<PipelineIssue>,
    /// `owner/name` of the folder's repository when its origin is on github.com.
    pub repo: String,
    /// Unsafe settings in Dockerfiles, Compose files, Kubernetes manifests and Terraform.
    pub infra: Vec<InfraIssue>,
    /// What the same files put on the internet on purpose, such as an ingress. Not findings: attack paths start here.
    pub entries: Vec<InfraIssue>,
    /// Package managers that install releases the moment they appear: (name, lockfile).
    pub cooldown: Vec<(String, String)>,
}

/// An unsafe setting in an infrastructure file (README "Infrastructure").
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct InfraIssue {
    /// The rule's id, explained in `features::infra`.
    pub rule: String,
    /// What it is about: the resource, service or variable. Never a secret's value.
    pub what: String,
    pub path: String,
    pub line: usize,
}

/// An unsafe pattern in a GitHub workflow or action (README "Pipeline").
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PipelineIssue {
    /// pwn-request | injection | write-all | no-permissions | self-hosted | publish-token
    pub rule: String,
    /// Anyone who can open an issue or a pull request can set it off.
    pub external: bool,
    /// What was found: the expression, the job or the command.
    pub what: String,
    pub path: String,
    pub line: usize,
}

/// A line of a project's own code that a rule flagged. What the rule says is kept once per rule: in `CodeScan`
/// for Opengrep's rules, in the code feature for the app's own.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct CodeIssue {
    /// The app's rule kind, or `opengrep:` and the rule id.
    pub rule: String,
    pub severity: String,
    pub path: String,
    pub line: usize,
    pub test: bool,
}

/// What a code rule says about the lines it flags.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct CodeRule {
    pub title: String,
    pub detail: String,
    pub advice: String,
    pub url: String,
}

/// Opengrep's last run on a folder.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct CodeScan {
    pub checked: i64,
    pub issues: Vec<CodeIssue>,
    /// Rule id -> what it says, for the rules in `issues`.
    pub rules: BTreeMap<String, CodeRule>,
    pub error: Option<String>,
}

/// A GitHub Action a workflow uses.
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

/// A container image a Dockerfile or Compose file names.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct ImageUse {
    pub image: String,
    pub path: String,
    pub line: usize,
}

/// A runtime or framework version a project declares, checked against its support dates.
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
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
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

/// A package that runs a script when it is installed.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Script {
    pub name: String,
    pub version: String,
    /// Empty when only the lockfile says that there is a script.
    pub command: String,
    pub lockfile: String,
}

/// One release line of a product at endoflife.date, with its support dates.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Cycle {
    pub cycle: String,
    pub codename: String,
    /// Date, `past`, or empty while no end is known.
    pub eol: String,
    pub latest: String,
}

/// What Trivy found inside an image.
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

/// A vulnerable system package inside an image.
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

/// The findings that were open when the user last marked the board as seen.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Seen {
    pub at: i64,
    pub items: BTreeMap<String, SeenItem>,
}

/// A finding as it was when seen, to tell new, worse and resolved ones apart.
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

/// One run of a fix, while it runs and afterwards.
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

/// The latest briefing's headline and main points, as the board shows them.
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

/// One main point of a briefing, linked to what it is about.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SummaryPoint {
    pub text: String,
    /// What the UI opens: `package:<key>`, `risk:<key>`, `news:<id>`
    pub link: String,
}

/// A lockfile of a project, and what to tell the user when it could only be read in part.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lockfile {
    pub path: String,
    pub ecosystem: String,
    pub package_count: usize,
    pub warning: Option<String>,
}

/// A package as installed in a project or on this computer.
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

/// A place in the source code that imports a package.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Import {
    pub path: String,
    pub line: usize,
    pub test: bool,
}

/// An advisory from OSV, as far as the board uses it.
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

/// The versions of one package an advisory affects.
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

/// An entry of CISA's list of vulnerabilities exploited in attacks.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Kev {
    pub name: String,
    pub description: String,
    pub added: String,
    pub ransomware: bool,
    /// The vendor and product as CISA names them, such as "Google" and "Chromium V8".
    pub vendor: String,
    pub product: String,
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

/// A package a GitHub advisory names, with the affected range.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct AdvisoryPackage {
    pub ecosystem: String,
    pub name: String,
    pub range: String,
    pub fixed: Option<String>,
}

/// A news source: a feed or an X search.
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
    /// The tracked product this source was added for; it goes when the product does.
    pub product: Option<String>,
}

/// One news item from a source.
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

/// Something that changed about a finding.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Event {
    pub at: i64,
    /// new | worse | resolved
    pub kind: String,
    /// Key of the package row or risk.
    pub key: String,
    #[serde(flatten)]
    pub item: SeenItem,
}

/// What deps.dev knows about one package, kept per `ecosystem|name`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Health {
    pub checked: i64,
    /// The installed versions it was asked about.
    pub versions: Vec<String>,
    /// Those of them that are deprecated.
    pub deprecated: Vec<String>,
    /// The package's default version, which registries call latest.
    pub latest: String,
    /// The latest version is deprecated too, so the whole package is.
    pub package_deprecated: bool,
    /// When the first and the newest version were published, 0 if unknown.
    pub first_release: i64,
    pub last_release: i64,
    /// The source repository, such as `github.com/lodash/lodash`.
    pub repo: String,
    /// OpenSSF Scorecard of that repository, out of 10.
    pub score: Option<f32>,
    /// Scorecard checks that scored 0.
    pub weak_checks: Vec<String>,
    /// Installed version -> the version published just before it, empty when there is none or it is unknown.
    pub previous: BTreeMap<String, String>,
}

/// Who published one version of an npm package, from the registry.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Publisher {
    /// The npm account that published it; empty when the registry does not say.
    pub by: String,
    /// Published from CI through trusted publishing, not with an account's token.
    pub trusted: bool,
    /// Carries a provenance attestation that says where and how it was built.
    pub provenance: bool,
    /// The package's maintainers when this version was published.
    pub maintainers: Vec<String>,
}

/// A project's threat level from one check on, until the next point.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LevelPoint {
    pub at: i64,
    /// severe | elevated | guarded | clear
    pub level: String,
    /// The reason for the level, as the gauge writes it.
    pub why: String,
    /// Open vulnerable packages to act on now.
    pub act: u32,
    /// Open vulnerable packages by severity; unknown counts as low.
    pub critical: u32,
    pub high: u32,
    pub moderate: u32,
    pub low: u32,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_part_knows_when_it_was_changed() {
        let mut p: Part<Vec<i32>> = vec![1].into();
        assert_eq!(p.len(), 1);
        assert!(!p.take_changed(), "reading is not a change");
        p.push(2);
        assert!(p.take_changed());
        assert!(!p.take_changed(), "taking the mark resets it");
        p.touch();
        assert!(p.take_changed());
    }

    #[test]
    fn reads_dismissals_saved_by_older_versions() {
        let old: Dismissal = serde_json::from_str("\"Accepted risk\"").unwrap();
        assert_eq!((old.status.as_str(), old.reason.as_str(), old.basis), ("accepted", "Accepted risk", None));
        let full: Dismissal = serde_json::from_str(r#"{"status":"planned","reason":"Next sprint","review":5}"#).unwrap();
        assert_eq!((full.status.as_str(), full.review), ("planned", 5));
    }

    #[test]
    fn shows_this_computer_as_a_folder_once_checked() {
        let mut s = State::default();
        assert!(s.machine_folder().is_none());
        s.settings.machine = true;
        s.machine.scanned = 7;
        s.machine.packages.push(Installed { name: "tool".into(), ..Default::default() });
        let f = s.machine_folder().unwrap();
        assert_eq!((f.id.as_str(), f.last_scan, f.scan.packages.len()), (MACHINE, 7, 1));
        assert_eq!(pkg_key("npm", "a", "1"), "npm|a|1");
        assert!(now_millis() / 1000 >= now() - 1);
    }

    #[test]
    fn loads_an_empty_state_with_default_settings() {
        let s: State = serde_json::from_str("{}").unwrap();
        assert_eq!(s.settings.interval_minutes, Settings::default().interval_minutes);
        assert!(s.folders.is_empty());
    }
}
