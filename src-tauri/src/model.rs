//! Everything that is persisted or sent to the UI.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};

pub fn now() -> i64 {
    chrono::Utc::now().timestamp()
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub interval_minutes: i64,
    pub x_interval_minutes: i64,
    pub notifications: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { interval_minutes: 60, x_interval_minutes: 180, notifications: true }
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
}
