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
    /// `folder|ecosystem|name|advisory` -> reason
    pub dismissed: BTreeMap<String, String>,
    /// Urgent findings the user has already been notified about.
    pub notified: BTreeSet<String>,
    pub settings: Settings,
    pub last_check: i64,
    pub last_x_check: i64,
    pub errors: Vec<String>,
    pub seeded: bool,
    /// Built-in sources this installation has already been given, so removed ones stay removed.
    pub offered: BTreeSet<String>,
    /// Services the user put on a folder's radar.
    pub custom_services: Vec<CustomService>,
    /// `folder|service` of detected services the user removed from the radar.
    pub hidden_services: BTreeSet<String>,
    /// `folder|service` -> the user's notes on a detected service.
    pub service_edits: HashMap<String, ServiceEdit>,
    /// Probe key -> latest health.
    pub health: HashMap<String, Health>,
    pub last_health: i64,
    /// Incident links the user has already been notified about.
    pub incidents_notified: BTreeSet<String>,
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
    pub summary: Option<Summary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub interval_minutes: i64,
    pub x_interval_minutes: i64,
    pub notifications: bool,
    /// Ask the public registries when installed versions were released.
    pub release_dates: bool,
    /// off | auto | apple | ollama. All of them run on this computer.
    pub summary_provider: String,
    /// Ollama model; empty picks the first local one.
    pub summary_model: String,
    /// Local hour from which the daily summary is written.
    pub summary_hour: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            interval_minutes: 60,
            x_interval_minutes: 180,
            notifications: true,
            release_dates: true,
            summary_provider: "auto".into(),
            summary_model: String::new(),
            summary_hour: 8,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Folder {
    pub id: String,
    pub name: String,
    pub path: String,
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
    /// Outside services this folder relies on, with the files that show it.
    pub services: Vec<Detected>,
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
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SummaryPoint {
    pub text: String,
    /// What the UI opens: `package:<key>`, `risk:<key>`, `news:<id>`, `service:<folder>|<id>`
    pub link: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Detected {
    pub id: String,
    pub evidence: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CustomService {
    pub id: String,
    pub folder_id: String,
    /// Set when the service comes from the built-in catalog.
    pub catalog_id: Option<String>,
    pub name: String,
    pub category: String,
    /// code | runs | ships
    pub ring: String,
    pub role: String,
    pub status_page: Option<String>,
    pub check_url: Option<String>,
    pub count_mentions: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ServiceEdit {
    pub role: String,
    pub ring: Option<String>,
    pub check_url: Option<String>,
    pub count_mentions: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Health {
    /// operational | degraded | incident | unknown
    pub state: String,
    pub description: String,
    pub incidents: Vec<Incident>,
    pub checked: i64,
    /// Last time the probe got an answer.
    pub ok_at: i64,
    pub error: Option<String>,
    /// State before the probe stopped answering.
    pub last_known: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Incident {
    pub name: String,
    /// investigating | identified | monitoring | ...
    pub stage: String,
    pub impact: String,
    pub started: String,
    pub url: String,
    pub components: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lockfile {
    pub path: String,
    pub ecosystem: String,
    pub package_count: usize,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Installed {
    pub ecosystem: String,
    pub name: String,
    pub version: String,
    pub direct: bool,
    pub dev: bool,
    pub lockfile: String,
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
