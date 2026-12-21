//! What the checks of a set of projects actually saw (README "Security posture"): how many installed packages were
//! matched against the vulnerability databases, files and lockfiles that could not be read, projects whose last
//! check failed, and what the app does not look at, so "no findings" is not read as "safe".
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

/// What the app does not look at with the current settings. Always true: git history is not searched for secrets,
/// only the checked-out branch is read, and some sources have no vulnerability data.
fn blind(s: &State) -> Vec<String> {
    let mut out = vec![];
    let settings = &s.settings;
    if !settings.release_dates {
        out.push("Release dates are off: brand-new releases and how far behind packages are are not known.".to_string());
    }
    if !settings.package_health {
        out.push("Package health is off: deprecations, Scorecard, maintainers and provenance are not checked.".to_string());
    }
    if !settings.code_scan {
        out.push("Code scanning is off: risky patterns in your own code are not looked for.".to_string());
    }
    if !settings.machine {
        out.push("This computer is not checked: credentials in files, global tools and editor extensions are not looked at.".to_string());
    }
    out.extend(
        [
            "Secrets are looked for in the files as they are now, not in the git history.",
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
        blind: blind(s),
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
        let always = blind(&s).len();
        s.settings.package_health = false;
        s.settings.machine = false;
        let b = blind(&s);
        assert!(b.len() > always && b.iter().any(|x| x.starts_with("Package health is off")));
    }
}
