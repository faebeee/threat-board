//! What the checks of a set of projects actually saw (README "Security posture"): how many installed packages were
//! matched against the vulnerability databases, files and lockfiles that could not be read, projects whose last
//! check failed, and what the app does not look at, so "no findings" is not read as "safe".
use crate::features::github;
use crate::shared::model::*;
use serde::Serialize;
use std::collections::HashSet;

/// How much of a set of projects the checks covered.
#[derive(Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Coverage {
    /// Distinct installed packages, GitHub Actions included, and those matched against the databases.
    pub packages: usize,
    pub checked: usize,
    /// Lockfiles that could not be read, with why: (path, warning).
    pub unreadable: Vec<(String, String)>,
    /// Dependency files the app found but does not read, such as a manifest without a lockfile.
    pub uncovered: Vec<String>,
    /// Projects whose last check failed: (name, error).
    pub failed: Vec<(String, String)>,
    /// When the least recently checked project was checked, 0 if one never was.
    pub oldest_check: i64,
    /// What is not looked at, given the settings.
    pub blind: Vec<String>,
}

/// "Code scanning is off", or for which of several projects it is; None when it runs for all of them.
fn off(s: &State, folders: &[&Folder], check: Check, what: &str) -> Option<String> {
    let without: Vec<&str> = folders.iter().filter(|f| !s.checks(f, check)).map(|f| f.name.as_str()).collect();
    match without.len() {
        0 => None,
        n if n == folders.len() => Some(format!("{what} is off")),
        _ => Some(format!("{what} is off for {}", without.join(", "))),
    }
}

/// What the app does not look at with the current settings. Always true: only the checked-out branch is read, and some sources have no vulnerability data.
fn blind(s: &State, folders: &[&Folder]) -> Vec<String> {
    let mut out = vec![];
    let settings = &s.settings;
    if !settings.release_dates {
        out.push("Release dates are off: brand-new releases and how far behind packages are are not known.".to_string());
    }
    if let Some(off) = off(s, folders, Check::PackageHealth, "Package health") {
        out.push(format!("{off}: deprecations, Scorecard, maintainers and provenance are not checked."));
    }
    if let Some(off) = off(s, folders, Check::Code, "Code scanning") {
        out.push(format!("{off}: risky patterns in your own code are not looked for."));
    }
    if !settings.machine {
        out.push("This computer is not checked: credentials in files, global tools and editor extensions are not looked at.".to_string());
    }
    if let Some(off) = off(s, folders, Check::SecretHistory, "Searching the git history for secrets") {
        out.push(format!("{off}: they are only looked for in the files as they are now."));
    }
    if folders.iter().any(|f| f.remote.is_some() && s.checks(f, Check::SecretHistory)) {
        out.push("The git history of repositories monitored on GitHub is not searched for secrets, as the app only keeps their current files.".to_string());
    }
    out.extend(s.past_secrets.values().filter_map(|p| p.error.clone()).collect::<std::collections::BTreeSet<_>>());
    out.extend(github::settings_gaps(s, folders));
    out.extend(
        [
            "Helm templates, and values that Terraform reads from variables or modules, are not resolved.",
            "Only the checked-out branch is read; other branches and uncommitted installs are not seen.",
            "Packages from private registries are only matched by name and version; nothing about them is asked online.",
            "Homebrew, Go binaries and marketplace extensions have no vulnerability data to match against.",
        ]
        .map(String::from),
    );
    out
}

/// The coverage of the projects in `folders`.
pub fn coverage(s: &State, folders: &[&Folder]) -> Coverage {
    let keys: HashSet<String> = folders.iter().flat_map(|f| &f.scan.packages).map(|p| pkg_key(&p.ecosystem, &p.name, &p.version)).collect();
    let prefix = |f: &Folder, path: &str| if folders.len() > 1 { format!("{}: {path}", f.name) } else { path.to_string() };
    Coverage {
        checked: keys.iter().filter(|k| s.matches.contains_key(*k)).count(),
        packages: keys.len(),
        unreadable: folders.iter().flat_map(|f| f.scan.lockfiles.iter().filter_map(move |l| Some((prefix(f, &l.path), l.warning.clone()?)))).collect(),
        uncovered: folders.iter().flat_map(|f| f.scan.uncovered.iter().map(move |u| prefix(f, u))).collect(),
        failed: folders.iter().filter_map(|f| Some((f.name.clone(), f.error.clone()?))).collect(),
        oldest_check: folders.iter().map(|f| f.last_scan).min().unwrap_or(0),
        blind: blind(s, folders),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_what_was_checked_and_what_was_not() {
        let mut a = Folder { name: "shop".into(), last_scan: 50, ..Default::default() };
        a.scan.packages = vec![Installed { ecosystem: "npm".into(), name: "x".into(), version: "1".into(), ..Default::default() }];
        a.scan.lockfiles = vec![Lockfile { path: "yarn.lock".into(), ecosystem: "npm".into(), package_count: 0, warning: Some("unsupported".into()) }];
        a.scan.uncovered = vec!["go.mod".into()];
        let mut b = Folder { name: "docs".into(), last_scan: 20, error: Some("missing".into()), ..Default::default() };
        b.scan.packages = vec![Installed { ecosystem: "npm".into(), name: "y".into(), version: "1".into(), ..Default::default() }];
        let mut s = State::default();
        s.matches.insert(pkg_key("npm", "x", "1"), vec![]);
        let c = coverage(&s, &[&a, &b]);
        assert_eq!((c.packages, c.checked, c.oldest_check), (2, 1, 20));
        assert_eq!(c.unreadable, [("shop: yarn.lock".to_string(), "unsupported".to_string())]);
        assert_eq!(c.uncovered, ["shop: go.mod"]);
        assert_eq!(c.failed, [("docs".to_string(), "missing".to_string())]);
        assert_eq!(coverage(&s, &[&a]).uncovered, ["go.mod"], "one project needs no name");
    }

    #[test]
    fn names_the_checks_that_are_off() {
        let mut s = State::default();
        let mut shop = Folder { name: "shop".into(), ..Default::default() };
        let docs = Folder { name: "docs".into(), ..Default::default() };
        let always = blind(&s, &[&shop, &docs]).len();
        s.settings.package_health = false;
        s.settings.machine = false;
        let b = blind(&s, &[&shop, &docs]);
        assert!(b.len() > always && b.iter().any(|x| x.starts_with("Package health is off:")));
        shop.checks.package_health = Some(true);
        assert!(blind(&s, &[&shop, &docs]).iter().any(|x| x.starts_with("Package health is off for docs:")));
        assert!(!blind(&s, &[&shop]).iter().any(|x| x.starts_with("Package health")));
    }
}
