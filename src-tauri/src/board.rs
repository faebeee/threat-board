//! Turns raw state into what the UI shows. This is where relevance is decided.
use crate::intel::normal_name;
use crate::model::*;
use crate::changes::{self, Changes};
use crate::threats::{self, ImageRow, Risk};
use crate::{intel, scan, version};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};

/// How much a finding matters for a folder, most urgent first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Tier {
    /// Known to be exploited, malicious, or critical in code you call yourself.
    Act,
    /// A runtime package you declare or import.
    Used,
    /// A runtime package that only another dependency needs.
    Indirect,
    /// Only reachable through development tooling, or a maintenance notice.
    Dev,
    Dismissed,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    folders: Vec<FolderView>,
    packages: Vec<PackageRow>,
    advisories: Vec<AdvisoryRow>,
    news: Vec<NewsRow>,
    sources: Vec<Source>,
    settings: Settings,
    last_check: i64,
    errors: Vec<String>,
    risks: Vec<Risk>,
    images: Vec<ImageRow>,
    changes: Changes,
    fixes: Vec<FixRun>,
    summary: Option<Summary>,
    machine: MachineView,
    histories: Vec<HistoryView>,
    github: GithubView,
    #[serde(flatten)]
    status: Status,
}

/// What the check of this computer found, in numbers.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MachineView {
    scanned: i64,
    tools: usize,
    extensions: usize,
    mcp_servers: usize,
    credentials: usize,
}

/// How far back the lockfile history of a folder reaches.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryView {
    folder_id: String,
    built: i64,
    commits: usize,
    since: i64,
    error: Option<String>,
}

/// What the engine knows besides the saved state.
#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// Device sign-in to GitHub that waits for the user to enter the code.
    pub github_device: Option<DeviceView>,
    pub has_x_token: bool,
    pub has_trivy: bool,
    pub writing_summary: bool,
    pub summary_error: Option<String>,
}

#[derive(Serialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DeviceView {
    pub user_code: String,
    pub uri: String,
    pub expires: i64,
    /// Why the sign-in ended without success.
    pub error: Option<String>,
}

/// The GitHub sign-in, without the token.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GithubView {
    login: Option<String>,
    method: Option<String>,
    error: Option<String>,
    /// This build can sign in through GitHub's device flow.
    device_flow: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RemoteView {
    repo: String,
    branch: String,
    private: bool,
    head: String,
    fetched: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderView {
    id: String,
    name: String,
    path: String,
    last_scan: i64,
    error: Option<String>,
    package_count: usize,
    unchecked: usize,
    lockfiles: Vec<Lockfile>,
    uncovered: Vec<String>,
    remote: Option<RemoteView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageRow {
    pub key: String,
    pub folder_id: String,
    pub ecosystem: String,
    pub name: String,
    pub tier: Tier,
    pub reason: String,
    pub severity: String,
    pub exploited: bool,
    pub malware: bool,
    pub epss: Option<f32>,
    pub direct: bool,
    pub dev: bool,
    pub traceable: bool,
    pub installs: Vec<Install>,
    pub imports: Vec<Import>,
    pub import_count: usize,
    /// The version that fixes every open advisory that has a fix.
    pub fix: Option<String>,
    /// How big the step to `fix` is, from the highest installed version.
    pub upgrade: Option<Upgrade>,
    pub unfixed: usize,
    pub advisories: Vec<Finding>,
}

/// The step from the installed version to the fix (README "Upgrade risk").
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Upgrade {
    pub from: String,
    pub to: String,
    /// major | minor | patch
    pub kind: &'static str,
    /// Semver allows it to break things: a new major, or any step before 1.0.
    pub breaking: bool,
    /// The package's latest version, when deps.dev told it and it is newer than the fix.
    pub latest: Option<String>,
    /// Where its release notes are: the source repository's releases, or the registry page.
    pub notes: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Install {
    pub version: String,
    pub lockfile: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub id: String,
    pub cve: Option<String>,
    pub summary: String,
    pub severity: String,
    pub score: Option<f32>,
    pub epss: Option<f32>,
    pub kev: Option<Kev>,
    pub malware: bool,
    pub informational: bool,
    pub fix: Option<String>,
    pub published: String,
    pub tier: Tier,
    /// The reason it was set aside, while that holds.
    pub dismissed: Option<String>,
    /// not_reachable | mitigated | wrong_match | accepted | planned | other, while dismissed
    pub status: Option<String>,
    pub review: Option<i64>,
    /// Why an earlier dismissal no longer holds.
    pub reopened: Option<String>,
    /// Whether the importing code names an affected function, when the advisory lists them.
    pub reach: Option<Reach>,
}

/// Lines naming an affected function, if any.
fn calls(f: &Finding) -> bool {
    f.reach.as_ref().is_some_and(|r| !r.calls.is_empty())
}

/// The importing code was searched and names none of the affected functions.
fn uncalled(f: &Finding) -> bool {
    f.reach.as_ref().is_some_and(|r| r.calls.is_empty())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AdvisoryRow {
    #[serde(flatten)]
    advisory: AdvisoryView,
    exploited: bool,
    /// affected | installed | past | none
    status: &'static str,
    /// Folder ids the status refers to.
    folders: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AdvisoryView {
    id: String,
    cve: Option<String>,
    summary: String,
    description: String,
    severity: String,
    kind: String,
    published: String,
    url: String,
    packages: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NewsRow {
    #[serde(flatten)]
    item: NewsItem,
    mentions: Vec<Mention>,
}

#[derive(Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Mention {
    label: String,
    /// True when the item names a vulnerability found in a folder, false when it only names a package in use.
    finding: bool,
    folders: Vec<String>,
}

fn severity_rank(s: &str) -> u8 {
    match s {
        "critical" => 0,
        "high" => 1,
        "moderate" => 2,
        "low" => 3,
        _ => 4,
    }
}

pub fn dismiss_key(folder: &str, ecosystem: &str, name: &str, advisory: &str) -> String {
    format!("{folder}|{ecosystem}|{name}|{advisory}")
}

/// Databases describe the same flaw under several ids. Returns one advisory per flaw, GitHub's if it has one.
fn dedupe<'a>(mut vulns: Vec<&'a Vuln>) -> Vec<&'a Vuln> {
    vulns.sort_by_key(|v| (!v.id.starts_with("GHSA-"), severity_rank(&v.severity), v.id.clone()));
    let mut seen: HashSet<&str> = HashSet::new();
    let mut out = vec![];
    for v in vulns {
        let ids: Vec<&str> = std::iter::once(&v.id).chain(&v.aliases).map(String::as_str).collect();
        if !ids.iter().any(|i| seen.contains(i)) {
            out.push(v);
        }
        seen.extend(ids);
    }
    out
}

pub fn packages(s: &State) -> Vec<PackageRow> {
    let mut rows = vec![];
    let machine = s.machine_folder();
    for folder in s.folders.iter().chain(machine.as_ref()) {
        let mut groups: BTreeMap<(&str, &str), Vec<&Installed>> = BTreeMap::new();
        for p in &folder.scan.packages {
            let hit = s.matches.get(&pkg_key(&p.ecosystem, &p.name, &p.version)).is_some_and(|m| !m.is_empty());
            if hit {
                groups.entry((&p.ecosystem, &p.name)).or_default().push(p);
            }
        }
        for ((ecosystem, name), installs) in groups {
            if let Some(r) = row(s, folder, ecosystem, name, &installs) {
                rows.push(r);
            }
        }
    }
    rows.sort_by(|a, b| {
        let k = |r: &PackageRow| (r.tier, !r.malware, !r.exploited, severity_rank(&r.severity));
        k(a).cmp(&k(b))
            .then(b.epss.unwrap_or(0.0).total_cmp(&a.epss.unwrap_or(0.0)))
            .then_with(|| a.name.cmp(&b.name))
    });
    rows
}

fn row(s: &State, folder: &Folder, ecosystem: &str, name: &str, installs: &[&Installed]) -> Option<PackageRow> {
    let direct = installs.iter().any(|p| p.direct);
    let dev = installs.iter().all(|p| p.dev);
    let imports = folder.scan.imports.get(&format!("{ecosystem}|{name}")).cloned().unwrap_or_default();
    let imported = imports.iter().any(|i| !i.test);
    let used = direct || imported;

    let ids = |p: &Installed| s.matches.get(&pkg_key(&p.ecosystem, &p.name, &p.version));
    let unique: HashSet<&String> = installs.iter().filter_map(|p| ids(p)).flatten().collect();
    let vulns = dedupe(unique.into_iter().filter_map(|id| s.vulns.get(id)).collect());
    let now = now();

    let mut findings: Vec<Finding> = vulns
        .into_iter()
        .map(|v| {
            let entry = v.entry(ecosystem, name);
            let informational = !entry.is_empty() && entry.iter().all(|a| a.informational);
            let all = || std::iter::once(&v.id).chain(&v.aliases);
            let kev = all().find_map(|i| s.kev.get(i)).cloned();
            let epss = all().filter_map(|i| s.epss.get(i)).copied().reduce(f32::max);
            // Only meaningful where the code imports the package: otherwise nothing was searched.
            let reach = s.reach.get(&format!("{}|{ecosystem}|{name}|{}", folder.id, v.id)).filter(|_| imported).cloned();
            let called = reach.as_ref().is_some_and(|r| !r.calls.is_empty());
            let not_called = reach.as_ref().is_some_and(|r| r.calls.is_empty());
            let facts = Basis { imported, called, kev: kev.is_some(), epss };
            let verdict = crate::triage::judge(s.dismissed.get(&dismiss_key(&folder.id, ecosystem, name, &v.id)), now, Some(&facts));
            let dismissed = verdict.dismissed;
            let critical = v.severity == "critical" || epss.is_some_and(|e| e >= 0.5);
            let tier = if dismissed.is_some() {
                Tier::Dismissed
            } else if v.malware {
                Tier::Act // Malware runs at install time, so dev-only is no protection.
            } else if dev || informational {
                Tier::Dev
            } else if kev.is_some() || (used && critical && !not_called) || (called && v.severity == "high") {
                Tier::Act
            } else if used {
                Tier::Used
            } else {
                Tier::Indirect
            };
            // Only the versions this advisory applies to need the upgrade.
            let fix = installs
                .iter()
                .filter(|p| ids(p).is_some_and(|m| all().any(|i| m.contains(i))))
                .map(|p| v.fix_for(ecosystem, name, &p.version))
                .collect::<Option<Vec<_>>>()
                .and_then(|f| f.into_iter().max_by(|a, b| version::compare(a, b)));
            Finding {
                id: v.id.clone(),
                cve: v.cve().map(str::to_string),
                summary: v.summary.clone(),
                severity: v.severity.clone(),
                score: v.score,
                published: v.published.clone(),
                malware: v.malware,
                epss,
                kev,
                informational,
                fix,
                tier,
                dismissed,
                status: verdict.status,
                review: verdict.review,
                reopened: verdict.reopened,
                reach,
            }
        })
        .collect();
    findings.sort_by(|a, b| {
        (a.tier, a.kev.is_none(), severity_rank(&a.severity)).cmp(&(b.tier, b.kev.is_none(), severity_rank(&b.severity)))
            .then(b.epss.unwrap_or(0.0).total_cmp(&a.epss.unwrap_or(0.0)))
    });
    let tier = findings.first()?.tier;
    let open: Vec<&Finding> = findings.iter().filter(|f| f.dismissed.is_none() || tier == Tier::Dismissed).collect();
    let exploited = open.iter().any(|f| f.kev.is_some());
    let malware = open.iter().any(|f| f.malware);
    let severity = open.iter().map(|f| f.severity.clone()).min_by_key(|s| severity_rank(s)).unwrap_or_default();
    let epss = open.iter().filter_map(|f| f.epss).reduce(f32::max);
    let mut reason = reason(tier, &open, direct, imported, dev);
    if ecosystem == intel::ACTIONS && malware && tier == Tier::Act {
        reason = "Attackers controlled this version. Move to a fixed one, and replace the secrets your workflows could read".into();
    } else if folder.id == MACHINE {
        reason = reason.replace("you depend on it directly", "it is installed on this computer").replace("You depend on it directly", "Installed on this computer");
    } else if ecosystem == intel::ACTIONS {
        reason = reason.replace("you depend on it directly", "your workflows run it").replace("You depend on it directly", "Your workflows run it");
    }
    let fix = open.iter().filter_map(|f| f.fix.clone()).max_by(|a, b| version::compare(a, b));
    let upgrade = fix.as_ref().and_then(|to| {
        let from = installs.iter().map(|p| p.version.as_str()).max_by(|a, b| version::compare(a, b))?;
        let (kind, breaking) = version::jump(from, to)?;
        let latest = s.health.get(&format!("{ecosystem}|{name}")).map(|h| h.latest.clone()).filter(|l| version::compare(l, to).is_gt());
        Some(Upgrade { from: from.into(), to: to.clone(), kind, breaking, latest, notes: crate::health::notes_url(s, ecosystem, name) })
    });
    Some(PackageRow {
        key: format!("{}|{ecosystem}|{name}", folder.id),
        folder_id: folder.id.clone(),
        ecosystem: ecosystem.into(),
        name: name.into(),
        fix,
        upgrade,
        unfixed: open.iter().filter(|f| f.fix.is_none() && !f.informational).count(),
        traceable: scan::traceable(ecosystem),
        installs: installs.iter().map(|p| Install { version: p.version.clone(), lockfile: p.lockfile.clone() }).collect(),
        import_count: imports.len(),
        imports: imports.into_iter().take(25).collect(),
        advisories: findings,
        tier,
        reason,
        severity,
        exploited,
        malware,
        epss,
        direct,
        dev,
    })
}

fn reason(tier: Tier, open: &[&Finding], direct: bool, imported: bool, dev: bool) -> String {
    let usage = if imported {
        "your code imports it"
    } else if direct {
        "you depend on it directly"
    } else {
        "another runtime dependency needs it"
    };
    match tier {
        Tier::Act if open.iter().any(|f| f.malware) => {
            "This version is reported as malicious. Treat machines that installed it as compromised".into()
        }
        Tier::Act if open.iter().any(|f| f.kev.is_some()) => format!("Attackers are exploiting this, and {usage}"),
        Tier::Act if open.iter().any(|f| f.tier == Tier::Act && calls(f)) => {
            let name = open.iter().filter(|f| f.tier == Tier::Act).find_map(|f| f.reach.as_ref()?.calls.first()).map(|c| c.symbol.clone()).unwrap_or_default();
            format!("Your code calls {name}, which the advisory names as affected")
        }
        Tier::Act if open.iter().any(|f| f.severity == "critical") => format!("Rated critical, and {usage}"),
        Tier::Act => format!("Likely to be exploited soon, and {usage}"),
        Tier::Used if imported && open.iter().all(|f| uncalled(f)) => "Your code imports it, but names none of the affected functions".into(),
        Tier::Used if imported => "Your code imports it".into(),
        Tier::Used => "You depend on it directly".into(),
        Tier::Indirect => "Only needed by another dependency".into(),
        Tier::Dev if dev => "Only used by development tooling".into(),
        Tier::Dev => "Maintenance notice, not a vulnerability".into(),
        Tier::Dismissed => "You dismissed every advisory".into(),
    }
}

/// Package names that are also ordinary words; a news item has to spell them `name.js` to count.
const COMMON_WORDS: &[&str] = &[
    "account", "address", "agent", "attack", "async", "base", "browser", "build", "bytes", "cache", "chrome", "client",
    "cloud", "code", "color", "colors", "command", "common", "config", "connect", "content", "context", "cookie", "core",
    "crypto", "data", "date", "debug", "defined", "delegates", "deploy", "digest", "either", "email", "engine", "error",
    "errors", "escape", "events", "express", "extend", "extended", "faker", "file", "files", "find", "flat", "form",
    "forms", "formula", "framework", "fresh", "generic", "glob", "global", "hash", "host", "hosts", "html", "http",
    "https", "icons", "image", "images", "index", "inherits", "input", "install", "instant", "itself", "json", "keyring",
    "link", "linux", "list", "local", "login", "macos", "mail", "marked", "match", "media", "memory", "merge", "model",
    "module", "motion", "native", "network", "news", "next", "node", "note", "notify", "number", "object", "once",
    "open", "options", "package", "parse", "password", "patch", "path", "plist", "process", "proxy", "query", "random",
    "react", "regex", "registry", "release", "remote", "request", "requests", "resolve", "rich", "router", "safe",
    "search", "secure", "security", "send", "server", "session", "shell", "signature", "site", "socket", "source",
    "split", "state", "stream", "string", "style", "table", "target", "test", "text", "through", "time", "token",
    "tools", "type", "types", "update", "upload", "user", "uuid", "validator", "version", "view", "wallet", "warning",
    "watch", "which", "windows", "word", "wheel", "write", "yargs", "zone",
];

/// Lowercase package name -> (is a direct dependency, folders)
type Names = HashMap<String, (bool, Vec<String>)>;
/// CVE -> folders it was found in
type Cves = HashMap<String, Vec<String>>;

fn index(s: &State, packages: &[PackageRow]) -> (Names, Cves) {
    let mut by_name = Names::new();
    for f in &s.folders {
        for p in &f.scan.packages {
            let e = by_name.entry(p.name.to_lowercase()).or_default();
            e.0 |= p.direct;
            if !e.1.contains(&f.id) {
                e.1.push(f.id.clone());
            }
        }
    }
    let mut by_cve = Cves::new();
    for p in packages {
        for cve in p.advisories.iter().filter(|a| a.dismissed.is_none()).filter_map(|a| a.cve.as_deref()) {
            let e = by_cve.entry(cve.to_string()).or_default();
            if !e.contains(&p.folder_id) {
                e.push(p.folder_id.clone());
            }
        }
    }

    (by_name, by_cve)
}

fn mentions(n: &NewsItem, (by_name, by_cve): &(Names, Cves)) -> Vec<Mention> {
    let mut mentions: Vec<Mention> = vec![];
    for cve in &n.cves {
        if let Some(f) = by_cve.get(cve.as_str()) {
            mentions.push(Mention { label: cve.clone(), finding: true, folders: f.clone() });
        }
    }
    for label in package_mentions(&format!("{} {}", n.title, n.summary), by_name) {
        let folders = by_name[&label].1.clone();
        mentions.push(Mention { label, finding: false, folders });
    }
    mentions
}

/// One installed package, for the exposure map's detail.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPackage {
    pub ecosystem: String,
    pub name: String,
    pub version: String,
    /// Declared by the project itself.
    pub direct: bool,
    /// Only needed to develop or build the project.
    pub dev: bool,
    /// The project's code imports it.
    pub imported: bool,
    /// The shortest chain of packages that pulls it in, from one the project declares down to its parent. Empty for
    /// a direct package, and where the lockfile gives no graph.
    pub via: Vec<String>,
}

/// What one project, or this computer, has installed.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inventory {
    pub folder_id: String,
    pub packages: Vec<InstalledPackage>,
}

/// Every installed package of every project and of this computer, once per version: direct ones first, then by name.
pub fn inventory(s: &State) -> Vec<Inventory> {
    let machine = s.machine_folder();
    s.folders
        .iter()
        .chain(machine.as_ref())
        .map(|f| {
            let mut seen: HashMap<(&str, &str, &str), usize> = HashMap::new();
            let mut packages: Vec<InstalledPackage> = vec![];
            for p in &f.scan.packages {
                let id = (p.ecosystem.as_str(), p.name.as_str(), p.version.as_str());
                if let Some(&i) = seen.get(&id) {
                    packages[i].direct |= p.direct;
                    packages[i].dev &= p.dev;
                    // Keep the shortest chain any lockfile gives.
                    if packages[i].direct {
                        packages[i].via.clear();
                    } else if !p.via.is_empty() && (packages[i].via.is_empty() || p.via.len() < packages[i].via.len()) {
                        packages[i].via = p.via.clone();
                    }
                    continue;
                }
                seen.insert(id, packages.len());
                let imported = f.scan.imports.contains_key(&format!("{}|{}", p.ecosystem, p.name))
                    || f.scan.imports.contains_key(&format!("{}|{}", p.ecosystem, normal_name(&p.ecosystem, &p.name)));
                packages.push(InstalledPackage { ecosystem: p.ecosystem.clone(), name: p.name.clone(), version: p.version.clone(), direct: p.direct, dev: p.dev, imported, via: if p.direct { vec![] } else { p.via.clone() } });
            }
            packages.sort_by(|a, b| (!a.direct, a.dev, &a.name, &a.version).cmp(&(!b.direct, b.dev, &b.name, &b.version)));
            Inventory { folder_id: f.id.clone(), packages }
        })
        .collect()
}

/// The briefing for the 24 hours from `from` to `to`, as the app words it.
pub fn briefing(s: &State, from: i64, to: i64) -> crate::briefing::Briefing {
    let rows = packages(s);
    let index = index(s, &rows);
    let period = s.news.iter().filter(|n| n.published >= from && n.published < to);
    let named = period.map(|n| (n.id.clone(), mentions(n, &index).into_iter().map(|m| m.label).collect::<Vec<_>>()));
    let named = named.filter(|(_, m)| !m.is_empty()).collect();
    crate::briefing::build(s, &rows, from, to, &named)
}

pub fn snapshot(s: &State, status: Status) -> Snapshot {
    let packages = packages(s);
    let risks = threats::risks(s);
    let index = index(s, &packages);
    let mut installed: HashMap<(&str, String), Vec<(&str, &str)>> = HashMap::new();
    let machine = s.machine_folder();
    for f in s.folders.iter().chain(machine.as_ref()) {
        for p in &f.scan.packages {
            installed.entry((&p.ecosystem, normal_name(&p.ecosystem, &p.name))).or_default().push((&f.id, &p.version));
        }
    }

    let advisories = s
        .advisories
        .iter()
        .map(|a| {
            let (mut affected, mut present) = (vec![], vec![]);
            for p in &a.packages {
                for (folder, v) in installed.get(&(p.ecosystem.as_str(), p.name.clone())).into_iter().flatten() {
                    let list = if version::in_range(v, &p.range) { &mut affected } else { &mut present };
                    if !list.contains(&folder.to_string()) {
                        list.push(folder.to_string());
                    }
                }
            }
            if let Some(f) = a.cve.as_deref().and_then(|c| index.1.get(c)) {
                affected.extend(f.iter().filter(|f| !affected.contains(f)).cloned().collect::<Vec<_>>());
            }
            // Only malicious versions matter once they are gone: they ran when they were installed.
            let past: Vec<String> = if a.kind == "malware" {
                s.folders
                    .iter()
                    .filter(|f| a.packages.iter().any(|p| !crate::history::past(s, &f.id, &p.ecosystem, &p.name, &p.range).is_empty()))
                    .map(|f| f.id.clone())
                    .collect()
            } else {
                vec![]
            };
            let (status, folders) = match (affected.is_empty(), present.is_empty(), past.is_empty()) {
                (false, ..) => ("affected", affected),
                (_, _, false) => ("past", past),
                (_, false, _) => ("installed", present),
                _ => ("none", vec![]),
            };
            let mut names: Vec<String> = vec![];
            for p in &a.packages {
                if !names.contains(&p.name) {
                    names.push(p.name.clone());
                }
            }
            AdvisoryRow {
                exploited: a.kind == "exploited" || a.cve.as_ref().is_some_and(|c| s.kev.contains_key(c)),
                status,
                folders,
                advisory: AdvisoryView {
                    id: a.id.clone(),
                    cve: a.cve.clone(),
                    summary: a.summary.clone(),
                    description: a.description.clone(),
                    severity: a.severity.clone(),
                    kind: a.kind.clone(),
                    published: a.published.clone(),
                    url: a.url.clone(),
                    packages: names,
                },
            }
        })
        .collect();

    let news = s
        .news
        .iter()
        .map(|n| NewsRow { item: n.clone(), mentions: mentions(n, &index) })
        .collect();

    Snapshot {
        folders: s
            .folders
            .iter()
            .map(|f| FolderView {
                id: f.id.clone(),
                name: f.name.clone(),
                path: f.path.clone(),
                last_scan: f.last_scan,
                error: f.error.clone(),
                package_count: f.scan.packages.iter().filter(|p| p.ecosystem != intel::ACTIONS).count(),
                unchecked: f
                    .scan
                    .packages
                    .iter()
                    .filter(|p| !s.matches.contains_key(&pkg_key(&p.ecosystem, &p.name, &p.version)))
                    .count(),
                lockfiles: f.scan.lockfiles.clone(),
                uncovered: f.scan.uncovered.clone(),
                remote: f.remote.as_ref().map(|r| RemoteView {
                    repo: r.repo.clone(),
                    branch: r.branch.clone(),
                    private: r.private,
                    head: r.head.clone(),
                    fetched: r.fetched,
                }),
            })
            .collect(),
        changes: changes::diff(s, &packages, &risks),
        images: threats::images(s),
        fixes: s.fixes.clone(),
        summary: s.summary.clone(),
        github: GithubView {
            login: s.github.as_ref().map(|a| a.login.clone()),
            method: s.github.as_ref().map(|a| a.method.clone()),
            error: s.github.as_ref().and_then(|a| a.error.clone()),
            device_flow: crate::github::CLIENT_ID.is_some(),
        },
        machine: MachineView {
            scanned: if s.settings.machine { s.machine.scanned } else { 0 },
            tools: s.machine.packages.iter().filter(|p| !p.lockfile.ends_with(".json")).count(),
            extensions: s.machine.extensions.len(),
            mcp_servers: s.machine.mcp.len(),
            credentials: s.machine.credentials.len(),
        },
        histories: s
            .folders
            .iter()
            .filter_map(|f| {
                let h = s.history.get(&f.id)?;
                Some(HistoryView { folder_id: f.id.clone(), built: h.built, commits: h.commits, since: h.since, error: h.error.clone() })
            })
            .collect(),
        packages,
        risks,
        advisories,
        news,
        sources: s.sources.clone(),
        settings: s.settings.clone(),
        last_check: s.last_check,
        errors: s.errors.clone(),
        status,
    }
}

/// Finds names of installed packages in free text, erring on the side of missing some over false alarms.
fn package_mentions(text: &str, by_name: &Names) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for word in text.split(|c: char| !(c.is_alphanumeric() || "@/-_.".contains(c))) {
        let word = word.trim_matches(['.', '-', '/', '_']).to_lowercase();
        if let Some(stem) = word.strip_suffix(".js").filter(|s| by_name.get(*s).is_some_and(|b| b.0)) {
            if !out.iter().any(|o| o == stem) {
                out.push(stem.into());
            }
            continue;
        }
        let Some((direct, _)) = by_name.get(&word) else { continue };
        let distinctive = word.contains(['-', '/', '_']);
        let plain = *direct && word.len() >= 4 && !COMMON_WORDS.contains(&word.as_str());
        if (distinctive || plain) && !out.contains(&word) {
            out.push(word);
        }
    }
    out.truncate(4);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pkg(name: &str, version: &str, direct: bool, dev: bool) -> Installed {
        Installed { ecosystem: "npm".into(), name: name.into(), version: version.into(), direct, dev, lockfile: "package-lock.json".into(), via: vec![] }
    }

    fn vuln(id: &str, aliases: &[&str], severity: &str, name: &str, fixed: Option<&str>) -> Vuln {
        Vuln {
            id: id.into(),
            aliases: aliases.iter().map(|s| s.to_string()).collect(),
            severity: severity.into(),
            affected: vec![Affected {
                ecosystem: "npm".into(),
                name: name.into(),
                ranges: vec![("0".into(), fixed.map(str::to_string))],
                closed: vec![],
                informational: false,
                symbols: vec![],
            }],
            ..Default::default()
        }
    }

    fn state(installs: Vec<Installed>, vulns: Vec<Vuln>) -> State {
        let mut s = State::default();
        for p in &installs {
            let ids = vulns.iter().filter(|v| v.affected[0].name == p.name).map(|v| v.id.clone()).collect();
            s.matches.insert(pkg_key("npm", &p.name, &p.version), ids);
        }
        s.vulns = vulns.into_iter().map(|v| (v.id.clone(), v)).collect();
        s.folders.push(Folder { id: "f".into(), scan: Scan { packages: installs, ..Default::default() }, ..Default::default() });
        s
    }

    #[test]
    fn ranks_by_relevance() {
        let mut s = state(
            vec![
                pkg("direct-high", "1.0.0", true, false),
                pkg("deep-critical", "1.0.0", false, false),
                pkg("direct-critical", "1.0.0", true, false),
                pkg("dev-critical", "1.0.0", true, true),
                pkg("deep-exploited", "1.0.0", false, false),
                pkg("dev-malware", "1.0.0", false, true),
                pkg("clean", "1.0.0", true, false),
            ],
            vec![
                vuln("GHSA-1", &[], "high", "direct-high", Some("1.2.0")),
                vuln("GHSA-2", &[], "critical", "deep-critical", None),
                vuln("GHSA-3", &[], "critical", "direct-critical", None),
                vuln("GHSA-4", &[], "critical", "dev-critical", None),
                vuln("GHSA-5", &["CVE-5"], "moderate", "deep-exploited", None),
                Vuln { malware: true, ..vuln("MAL-6", &[], "critical", "dev-malware", None) },
            ],
        );
        s.kev.insert("CVE-5".into(), Kev::default());
        let rows = packages(&s);
        let got: Vec<_> = rows.iter().map(|r| (r.name.as_str(), r.tier)).collect();
        assert_eq!(got, [
            ("dev-malware", Tier::Act),
            ("deep-exploited", Tier::Act),
            ("direct-critical", Tier::Act),
            ("direct-high", Tier::Used),
            ("deep-critical", Tier::Indirect),
            ("dev-critical", Tier::Dev),
        ]);

        s.dismissed.insert(dismiss_key("f", "npm", "direct-critical", "GHSA-3"), crate::triage::dismissal("not_reachable", "Not reachable", 0, 0, None));
        assert_eq!(packages(&s).last().unwrap().tier, Tier::Dismissed);
    }

    #[test]
    fn reopens_a_dismissal_when_the_facts_get_worse() {
        let mut s = state(vec![pkg("a", "1.0.0", true, false)], vec![vuln("GHSA-1", &["CVE-1"], "high", "a", None)]);
        let basis = Basis { imported: false, called: false, kev: false, epss: None };
        s.dismissed.insert(dismiss_key("f", "npm", "a", "GHSA-1"), crate::triage::dismissal("accepted", "Accepted risk", 30, now(), Some(basis)));
        let r = &packages(&s)[0];
        assert_eq!((r.tier, r.advisories[0].status.as_deref(), r.advisories[0].review.is_some()), (Tier::Dismissed, Some("accepted"), true));
        s.kev.insert("CVE-1".into(), Kev::default());
        let r = &packages(&s)[0];
        assert_eq!((r.tier, r.advisories[0].dismissed.as_deref()), (Tier::Act, None));
        assert!(r.advisories[0].reopened.as_deref().unwrap().starts_with("CISA added it"));
    }

    #[test]
    fn ranks_by_calls_to_affected_functions() {
        let mut s = state(
            vec![pkg("crit", "1.0.0", true, false), pkg("high", "1.0.0", false, false), pkg("deep", "1.0.0", false, false)],
            vec![vuln("GHSA-1", &[], "critical", "crit", None), vuln("GHSA-2", &[], "high", "high", None), vuln("GHSA-3", &[], "critical", "deep", None)],
        );
        let import = vec![Import { path: "src/a.ts".into(), line: 1, test: false }];
        for name in ["crit", "high"] {
            s.folders[0].scan.imports.insert(format!("npm|{name}"), import.clone());
        }
        let call = Call { path: "src/a.ts".into(), line: 4, symbol: "render".into() };
        s.reach.insert("f|npm|crit|GHSA-1".into(), Reach { symbols: vec!["render".into()], calls: vec![] });
        s.reach.insert("f|npm|high|GHSA-2".into(), Reach { symbols: vec!["render".into()], calls: vec![call] });
        // Not imported, so the search result means nothing and is ignored.
        s.reach.insert("f|npm|deep|GHSA-3".into(), Reach { symbols: vec!["x".into()], calls: vec![] });
        let rows = packages(&s);
        let got: Vec<_> = rows.iter().map(|r| (r.name.as_str(), r.tier, r.reason.as_str())).collect();
        assert_eq!(got, [
            ("high", Tier::Act, "Your code calls render, which the advisory names as affected"),
            ("crit", Tier::Used, "Your code imports it, but names none of the affected functions"),
            ("deep", Tier::Indirect, "Only needed by another dependency"),
        ]);
        assert!(rows[2].advisories[0].reach.is_none());
    }

    #[test]
    fn ranks_tools_of_this_computer_like_a_project() {
        let mut s = state(vec![], vec![vuln("GHSA-1", &[], "high", "tool", Some("2.0.0"))]);
        let tool = Installed { lockfile: "/opt/homebrew/lib/node_modules".into(), ..pkg("tool", "1.0.0", true, false) };
        s.machine = Machine { scanned: 1, packages: vec![tool], ..Default::default() };
        s.matches.insert(pkg_key("npm", "tool", "1.0.0"), vec!["GHSA-1".into()]);
        let rows = packages(&s);
        assert_eq!((rows[0].folder_id.as_str(), rows[0].tier, rows[0].reason.as_str()), (MACHINE, Tier::Used, "Installed on this computer"));
        s.settings.machine = false;
        assert!(packages(&s).is_empty());
    }

    #[test]
    fn merges_aliases_and_picks_highest_fix() {
        let s = state(
            vec![pkg("a", "1.0.0", true, false)],
            vec![
                vuln("GHSA-1", &["CVE-1"], "high", "a", Some("1.2.0")),
                vuln("OSV-1", &["CVE-1"], "unknown", "a", Some("1.2.0")),
                vuln("GHSA-2", &["CVE-2"], "low", "a", Some("1.10.0")),
                vuln("GHSA-3", &["CVE-3"], "low", "a", None),
            ],
        );
        let r = &packages(&s)[0];
        assert_eq!(r.advisories.len(), 3);
        assert_eq!((r.fix.as_deref(), r.unfixed), (Some("1.10.0"), 1));
        let u = r.upgrade.as_ref().unwrap();
        assert_eq!((u.from.as_str(), u.to.as_str(), u.kind, u.breaking, u.latest.clone()), ("1.0.0", "1.10.0", "minor", false, None));
        assert_eq!(u.notes, "https://www.npmjs.com/package/a");
    }

    #[test]
    fn links_release_notes_and_the_latest_version_from_package_health() {
        let mut s = state(vec![pkg("a", "1.0.0", true, false)], vec![vuln("GHSA-1", &["CVE-1"], "high", "a", Some("2.0.1"))]);
        s.health.insert("npm|a".into(), crate::health::Health { latest: "3.1.0".into(), repo: "github.com/o/a".into(), ..Default::default() });
        let rows = packages(&s);
        let u = rows[0].upgrade.as_ref().unwrap();
        assert_eq!((u.kind, u.breaking, u.latest.as_deref(), u.notes.as_str()), ("major", true, Some("3.1.0"), "https://github.com/o/a/releases"));
    }

    #[test]
    fn recognises_packages_in_news() {
        let names = [("lodash", true), ("next", true), ("debug", true), ("event-stream", false), ("qs", true)]
            .map(|(n, d)| (n.to_string(), (d, vec!["f".to_string()])))
            .into();
        assert_eq!(package_mentions("Next.js and Lodash hit; debug the event-stream.", &names), ["next", "lodash", "event-stream"]);
        assert!(package_mentions("What comes next? Debug builds", &names).is_empty());
    }

    #[test]
    fn lists_installed_packages_once_per_version() {
        let p = |name: &str, version: &str, direct: bool, dev: bool| crate::model::Installed {
            ecosystem: "npm".into(),
            name: name.into(),
            version: version.into(),
            direct,
            dev,
            lockfile: "package-lock.json".into(),
            via: vec![],
        };
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.packages = vec![p("qs", "6.0.0", false, true), p("lodash", "4.17.15", false, false), p("qs", "6.0.0", true, false), p("ajv", "8.0.0", false, true)];
        f.scan.imports.insert("npm|lodash".into(), vec![]);
        let s = State { folders: vec![f], ..Default::default() };
        let inv = inventory(&s);
        let got: Vec<(&str, bool, bool, bool)> = inv[0].packages.iter().map(|p| (p.name.as_str(), p.direct, p.dev, p.imported)).collect();
        assert_eq!(got, [("qs", true, false, false), ("lodash", false, false, true), ("ajv", false, true, false)]);
    }

    #[test]
    fn inventory_keeps_the_shortest_chain() {
        let p = |lockfile: &str, direct: bool, via: &[&str]| crate::model::Installed {
            ecosystem: "npm".into(),
            name: "micromatch".into(),
            version: "4.0.5".into(),
            direct,
            dev: false,
            lockfile: lockfile.into(),
            via: via.iter().map(|s| s.to_string()).collect(),
        };
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.packages = vec![p("a/package-lock.json", false, &["tailwindcss", "fast-glob"]), p("b/package-lock.json", false, &["fast-glob"])];
        let s = State { folders: vec![f.clone()], ..Default::default() };
        assert_eq!(inventory(&s)[0].packages[0].via, ["fast-glob"]);
        // Declared directly anywhere: no chain at all.
        f.scan.packages.push(p("c/package-lock.json", true, &[]));
        let s = State { folders: vec![f], ..Default::default() };
        assert!(inventory(&s)[0].packages[0].via.is_empty());
    }
}
