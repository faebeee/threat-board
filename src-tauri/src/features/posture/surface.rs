//! The supply chain of a set of projects in numbers (README "Security posture"): how many packages they install
//! and how deep, how many run code when installed, how many people can publish their direct npm dependencies and
//! whether those releases carry provenance, and how far behind the latest releases the direct dependencies are.
use crate::shared::model::*;
use crate::shared::naming::ACTIONS;
use serde::Serialize;
use std::collections::{BTreeSet, HashSet};

const YEAR: f32 = 365.25 * 86_400.0;
/// How many of the most outdated direct dependencies are named.
const LAGGING: usize = 5;

/// What a set of projects installs and who stands behind it.
#[derive(Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Surface {
    /// Distinct installed packages (name and version), GitHub Actions left out.
    pub packages: usize,
    /// Of them: declared by the project.
    pub direct: usize,
    /// Pulled in by other packages.
    pub indirect: usize,
    /// Only needed for development.
    pub dev: usize,
    /// Package ecosystems, such as npm and PyPI.
    pub ecosystems: Vec<String>,
    /// GitHub Actions the workflows run.
    pub actions: usize,
    /// Packages that run a script when installed.
    pub scripts: usize,
    /// Direct npm dependencies, and those whose publisher the registry told.
    pub npm_direct: usize,
    pub npm_known: usize,
    /// Distinct npm accounts that could publish those of them that are known.
    pub maintainers: usize,
    /// Known ones that rest on a single maintainer account.
    pub single_maintainer: usize,
    /// Known ones published from CI with trusted publishing or a provenance attestation.
    pub provenance: usize,
    /// Years between the installed and the latest release, added up over the direct dependencies where both dates
    /// are known (libyears).
    pub libyears: f32,
    /// Direct dependencies with both dates known, and those behind the latest release.
    pub dated: usize,
    pub behind: usize,
    /// The direct dependencies furthest behind.
    pub lagging: Vec<Lag>,
}

/// A direct dependency behind its latest release.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Lag {
    pub name: String,
    pub version: String,
    pub latest: String,
    pub years: f32,
}

/// The supply chain of the projects in `folders`.
pub fn surface(s: &State, folders: &[&Folder]) -> Surface {
    let installed: Vec<&Installed> = folders.iter().flat_map(|f| &f.scan.packages).collect();
    let packages: Vec<&Installed> = installed.iter().copied().filter(|p| p.ecosystem != ACTIONS).collect();
    let distinct = |keep: &dyn Fn(&Installed) -> bool| -> HashSet<String> {
        packages.iter().filter(|p| keep(p)).map(|p| pkg_key(&p.ecosystem, &p.name, &p.version)).collect()
    };
    let all = distinct(&|_| true);
    let direct = distinct(&|p| p.direct);
    let dev = distinct(&|p| p.dev);
    let scripts: HashSet<(&str, &str)> = folders.iter().flat_map(|f| &f.scan.threats.scripts).map(|x| (x.name.as_str(), x.version.as_str())).collect();
    let actions: HashSet<&str> = folders.iter().flat_map(|f| &f.scan.threats.actions).map(|a| a.name.as_str()).collect();

    let npm: BTreeSet<(&str, &str)> = packages.iter().filter(|p| p.direct && p.ecosystem == "npm").map(|p| (p.name.as_str(), p.version.as_str())).collect();
    let known: Vec<&Publisher> = npm.iter().filter_map(|(n, v)| s.publishers.get(&pkg_key("npm", n, v))).collect();
    let maintainers: HashSet<&str> =
        known.iter().flat_map(|p| p.maintainers.iter().map(String::as_str).chain((!p.by.is_empty()).then_some(p.by.as_str()))).collect();

    let mut lags = vec![];
    let mut dated = 0;
    let declared: BTreeSet<(&str, &str, &str)> =
        packages.iter().filter(|p| p.direct).map(|p| (p.ecosystem.as_str(), p.name.as_str(), p.version.as_str())).collect();
    for (eco, name, version) in declared {
        let Some(h) = s.health.get(&format!("{eco}|{name}")) else { continue };
        let Some(released) = s.releases.get(&pkg_key(eco, name, version)).copied().filter(|t| *t > 1) else { continue };
        if h.latest.is_empty() || h.last_release == 0 {
            continue;
        }
        dated += 1;
        if h.latest != version && h.last_release > released {
            lags.push(Lag { name: name.into(), version: version.into(), latest: h.latest.clone(), years: (h.last_release - released) as f32 / YEAR });
        }
    }
    lags.sort_by(|a, b| b.years.total_cmp(&a.years));

    Surface {
        packages: all.len(),
        direct: direct.len(),
        indirect: all.len() - direct.len(),
        dev: dev.len(),
        ecosystems: packages.iter().map(|p| p.ecosystem.clone()).collect::<BTreeSet<_>>().into_iter().collect(),
        actions: actions.len(),
        scripts: scripts.len(),
        npm_direct: npm.len(),
        npm_known: known.len(),
        maintainers: maintainers.len(),
        single_maintainer: known.iter().filter(|p| p.maintainers.len() == 1).count(),
        provenance: known.iter().filter(|p| p.trusted || p.provenance).count(),
        libyears: lags.iter().map(|l| l.years).sum(),
        dated,
        behind: lags.len(),
        lagging: lags.into_iter().take(LAGGING).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pkg(eco: &str, name: &str, version: &str, direct: bool, dev: bool) -> Installed {
        Installed { ecosystem: eco.into(), name: name.into(), version: version.into(), direct, dev, lockfile: "l".into(), via: vec![] }
    }

    #[test]
    fn counts_the_packages_and_what_runs_at_install() {
        let mut a = Folder { id: "a".into(), ..Default::default() };
        a.scan.packages = vec![
            pkg("npm", "x", "1", true, false),
            pkg("npm", "y", "1", false, false),
            pkg("npm", "t", "1", true, true),
            pkg(ACTIONS, "o/c", "v4", true, false),
        ];
        a.scan.threats.scripts = vec![Script { name: "y".into(), version: "1".into(), ..Default::default() }];
        a.scan.threats.actions = vec![ActionUse { name: "o/c".into(), ..Default::default() }];
        let mut b = Folder { id: "b".into(), ..Default::default() };
        b.scan.packages = vec![pkg("npm", "x", "1", true, false), pkg("PyPI", "z", "2", false, false)];
        let got = surface(&State::default(), &[&a, &b]);
        assert_eq!((got.packages, got.direct, got.indirect, got.dev), (4, 2, 2, 1));
        assert_eq!((got.ecosystems.join(","), got.actions, got.scripts), ("PyPI,npm".to_string(), 1, 1));
    }

    #[test]
    fn counts_who_can_publish_and_provenance() {
        let mut f = Folder::default();
        f.scan.packages = vec![pkg("npm", "a", "1", true, false), pkg("npm", "b", "1", true, false), pkg("npm", "c", "1", true, false)];
        let mut s = State::default();
        let publisher = |by: &str, maintainers: &[&str], trusted: bool| Publisher {
            by: by.into(),
            trusted,
            provenance: false,
            maintainers: maintainers.iter().map(|m| m.to_string()).collect(),
        };
        s.publishers.insert(pkg_key("npm", "a", "1"), publisher("ann", &["ann"], false));
        s.publishers.insert(pkg_key("npm", "b", "1"), publisher("bob", &["bob", "ann", "cy"], true));
        let got = surface(&s, &[&f]);
        assert_eq!((got.npm_direct, got.npm_known, got.maintainers, got.single_maintainer, got.provenance), (3, 2, 3, 1, 1));
    }

    #[test]
    fn adds_up_how_far_behind_direct_dependencies_are() {
        let mut f = Folder::default();
        f.scan.packages = vec![pkg("npm", "old", "1.0.0", true, false), pkg("npm", "new", "3.0.0", true, false), pkg("npm", "deep", "1.0.0", false, false)];
        let year = YEAR as i64;
        let mut s = State::default();
        s.releases.insert(pkg_key("npm", "old", "1.0.0"), 1000);
        s.releases.insert(pkg_key("npm", "new", "3.0.0"), 1000 + 2 * year);
        let health = |latest: &str, last: i64| Health { latest: latest.into(), last_release: last, ..Default::default() };
        s.health.insert("npm|old".into(), health("2.0.0", 1000 + 2 * year));
        s.health.insert("npm|new".into(), health("3.0.0", 1000 + 2 * year));
        s.health.insert("npm|deep".into(), health("9.0.0", 1000 + 5 * year));
        let got = surface(&s, &[&f]);
        assert_eq!((got.dated, got.behind), (2, 1));
        assert!((got.libyears - 2.0).abs() < 0.01);
        assert_eq!((got.lagging[0].name.as_str(), got.lagging[0].latest.as_str()), ("old", "2.0.0"));
    }
}
