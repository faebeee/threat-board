//! The snapshot: everything the board shows, put together from every feature after each change.
use crate::features::changes::Changes;
use crate::features::packages::PackageRow;
use crate::features::{changes, containers, intel, packages, paths, posture, risks, services, software};
use crate::shared::findings::Risk;
use crate::shared::model::*;
use crate::shared::naming::ACTIONS;
use serde::Serialize;

/// Everything the board shows, sent to the UI after every change.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    folders: Vec<FolderView>,
    packages: Vec<PackageRow>,
    advisories: Vec<intel::AdvisoryRow>,
    news: Vec<intel::NewsRow>,
    sources: Vec<Source>,
    settings: Settings,
    last_check: i64,
    errors: Vec<String>,
    risks: Vec<Risk>,
    images: Vec<containers::ImageRow>,
    changes: Changes,
    fixes: Vec<FixRun>,
    summary: Option<Summary>,
    machine: MachineView,
    software: software::SoftwareView,
    services: services::ServicesView,
    endpoints: Vec<Endpoint>,
    attack_paths: Vec<paths::AttackPath>,
    histories: Vec<HistoryView>,
    github: GithubView,
    posture: posture::PostureView,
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
    pub has_opengrep: bool,
    pub writing_summary: bool,
    pub summary_error: Option<String>,
    /// A new version of the app that can be installed.
    pub update: Option<UpdateView>,
}

/// A new version of the app, found on GitHub Releases.
#[derive(Serialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UpdateView {
    pub version: String,
    /// The release notes, as Markdown.
    pub notes: String,
    /// The release page on GitHub.
    pub url: String,
}

/// A device sign-in to GitHub that waits for the user to enter the code.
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

/// Where a project monitored from GitHub comes from.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RemoteView {
    repo: String,
    branch: String,
    private: bool,
    head: String,
    fetched: i64,
}

/// A monitored project, without its scan.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderView {
    id: String,
    name: String,
    /// The name it has unless the user gave it another.
    own_name: String,
    importance: Importance,
    checks: Checks,
    path: String,
    last_scan: i64,
    error: Option<String>,
    package_count: usize,
    unchecked: usize,
    lockfiles: Vec<Lockfile>,
    uncovered: Vec<String>,
    remote: Option<RemoteView>,
}

/// What the board shows for this state, with what the engine knows besides it.
pub fn snapshot(s: &State, status: Status) -> Snapshot {
    let packages = packages::packages(s);
    let risks = risks::risks(s);
    let index = intel::index(s, &packages);
    let advisories = intel::advisory_rows(s, &index);
    let news = intel::news_rows(s, &index);

    Snapshot {
        folders: s
            .folders
            .iter()
            .map(|f| FolderView {
                id: f.id.clone(),
                name: f.name.clone(),
                own_name: f.own_name(),
                importance: f.importance,
                checks: f.checks.clone(),
                path: f.path.clone(),
                last_scan: f.last_scan,
                error: f.error.clone(),
                package_count: f.scan.packages.iter().filter(|p| p.ecosystem != ACTIONS).count(),
                unchecked: f.scan.packages.iter().filter(|p| !s.matches.contains_key(&pkg_key(&p.ecosystem, &p.name, &p.version))).count(),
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
        posture: posture::view(s, &packages, now()),
        images: containers::images(s),
        fixes: s.fixes.clone(),
        summary: s.summary.clone(),
        github: GithubView {
            login: s.github.as_ref().map(|a| a.login.clone()),
            method: s.github.as_ref().map(|a| a.method.clone()),
            error: s.github.as_ref().and_then(|a| a.error.clone()),
            device_flow: crate::features::github::CLIENT_ID.is_some(),
        },
        software: software::view(s),
        services: services::view(s),
        endpoints: s.endpoints.clone(),
        attack_paths: paths::paths(s, &packages, &risks),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn puts_the_board_together() {
        let mut f = Folder { id: "f".into(), name: "shop".into(), last_scan: 5, ..Default::default() };
        f.scan.packages = vec![
            Installed { ecosystem: "npm".into(), name: "a".into(), version: "1.0.0".into(), ..Default::default() },
            Installed { ecosystem: ACTIONS.into(), name: "x/y".into(), version: "v1".into(), ..Default::default() },
        ];
        f.remote = Some(Remote { repo: "acme/shop".into(), branch: "main".into(), ..Default::default() });
        let mut s = State { folders: vec![f], ..Default::default() };
        s.matches.insert(pkg_key("npm", "a", "1.0.0"), vec![]);
        s.history.insert("f".into(), History { built: 9, commits: 3, ..Default::default() });
        let status = Status { has_trivy: true, ..Default::default() };
        let v = serde_json::to_value(snapshot(&s, status)).unwrap();
        assert_eq!(v["folders"][0]["packageCount"], 1);
        assert_eq!(v["folders"][0]["unchecked"], 1);
        assert_eq!(v["folders"][0]["remote"]["repo"], "acme/shop");
        assert_eq!((v["folders"][0]["ownName"].as_str(), v["folders"][0]["importance"].as_str()), (Some("acme/shop"), Some("normal")));
        assert!(v["folders"][0]["checks"]["codeScan"].is_null());
        assert_eq!(v["histories"][0]["commits"], 3);
        assert_eq!(v["hasTrivy"], true);
        assert_eq!(v["machine"]["scanned"], 0);
        assert!(v["packages"].as_array().unwrap().is_empty());
        assert_eq!((v["posture"]["all"]["surface"]["packages"].as_u64(), v["posture"]["all"]["surface"]["actions"].as_u64()), (Some(1), Some(0)));
    }
}
