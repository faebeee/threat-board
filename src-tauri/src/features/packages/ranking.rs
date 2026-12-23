//! Ranks vulnerable packages by how much they concern each project: whether the code imports them, calls an
//! affected function, whether attackers exploit the flaw, and how it would be fixed.
use crate::features::{health, projects};
use crate::shared::model::*;
use crate::shared::naming::ACTIONS;
use crate::shared::{triage, version};
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};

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
    /// Every advisory of it was set aside.
    Dismissed,
}

/// One vulnerable package of one project, with its advisories and how to fix it.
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

/// One installed version of a package and the lockfile that holds it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Install {
    pub version: String,
    pub lockfile: String,
}

/// One advisory of a package row, with what is known about it and its triage state.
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

/// Sort order of an advisory severity, most severe first.
fn severity_rank(s: &str) -> u8 {
    match s {
        "critical" => 0,
        "high" => 1,
        "moderate" => 2,
        "low" => 3,
        _ => 4,
    }
}

/// The key a dismissal of one advisory of one package in one folder is stored under.
pub fn dismiss_key(folder: &str, ecosystem: &str, name: &str, advisory: &str) -> String {
    format!("{folder}|{ecosystem}|{name}|{advisory}")
}

/// Databases describe the same flaw under several ids. Returns one advisory per flaw, GitHub's if it has one.
fn dedupe(mut vulns: Vec<&Vuln>) -> Vec<&Vuln> {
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

/// Every vulnerable package of every project and of this computer, most urgent first.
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
        let k = |r: &PackageRow| (r.tier, !r.malware, !r.exploited, severity_rank(&r.severity), s.importance(&r.folder_id));
        k(a).cmp(&k(b)).then(b.epss.unwrap_or(0.0).total_cmp(&a.epss.unwrap_or(0.0))).then_with(|| a.name.cmp(&b.name))
    });
    rows
}

/// The row of one package in one folder, or None if none of its versions has an advisory.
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
            let verdict = triage::judge(s.dismissed.get(&dismiss_key(&folder.id, ecosystem, name, &v.id)), now, Some(&facts));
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
        (a.tier, a.kev.is_none(), severity_rank(&a.severity))
            .cmp(&(b.tier, b.kev.is_none(), severity_rank(&b.severity)))
            .then(b.epss.unwrap_or(0.0).total_cmp(&a.epss.unwrap_or(0.0)))
    });
    let tier = findings.first()?.tier;
    let open: Vec<&Finding> = findings.iter().filter(|f| f.dismissed.is_none() || tier == Tier::Dismissed).collect();
    let exploited = open.iter().any(|f| f.kev.is_some());
    let malware = open.iter().any(|f| f.malware);
    let severity = open.iter().map(|f| f.severity.clone()).min_by_key(|s| severity_rank(s)).unwrap_or_default();
    let epss = open.iter().filter_map(|f| f.epss).reduce(f32::max);
    let mut reason = reason(tier, &open, direct, imported, dev);
    if ecosystem == ACTIONS && malware && tier == Tier::Act {
        reason = "Attackers controlled this version. Move to a fixed one, and replace the secrets your workflows could read".into();
    } else if folder.id == MACHINE {
        reason =
            reason.replace("you depend on it directly", "it is installed on this computer").replace("You depend on it directly", "Installed on this computer");
    } else if ecosystem == ACTIONS {
        reason = reason.replace("you depend on it directly", "your workflows run it").replace("You depend on it directly", "Your workflows run it");
    }
    let fix = open.iter().filter_map(|f| f.fix.clone()).max_by(|a, b| version::compare(a, b));
    let upgrade = fix.as_ref().and_then(|to| {
        let from = installs.iter().map(|p| p.version.as_str()).max_by(|a, b| version::compare(a, b))?;
        let (kind, breaking) = version::jump(from, to)?;
        let latest = s.health.get(&format!("{ecosystem}|{name}")).map(|h| h.latest.clone()).filter(|l| version::compare(l, to).is_gt());
        Some(Upgrade { from: from.into(), to: to.clone(), kind, breaking, latest, notes: health::notes_url(s, ecosystem, name) })
    });
    Some(PackageRow {
        key: format!("{}|{ecosystem}|{name}", folder.id),
        folder_id: folder.id.clone(),
        ecosystem: ecosystem.into(),
        name: name.into(),
        fix,
        upgrade,
        unfixed: open.iter().filter(|f| f.fix.is_none() && !f.informational).count(),
        traceable: projects::traceable(ecosystem),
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

/// The sentence that says why the row is in its tier.
fn reason(tier: Tier, open: &[&Finding], direct: bool, imported: bool, dev: bool) -> String {
    let usage = if imported {
        "your code imports it"
    } else if direct {
        "you depend on it directly"
    } else {
        "another runtime dependency needs it"
    };
    match tier {
        Tier::Act if open.iter().any(|f| f.malware) => "This version is reported as malicious. Treat machines that installed it as compromised".into(),
        Tier::Act if open.iter().any(|f| f.kev.is_some()) => {
            format!("Attackers are exploiting this, and {usage}")
        }
        Tier::Act if open.iter().any(|f| f.tier == Tier::Act && calls(f)) => {
            let name = open.iter().filter(|f| f.tier == Tier::Act).find_map(|f| f.reach.as_ref()?.calls.first()).map(|c| c.symbol.clone()).unwrap_or_default();
            format!("Your code calls {name}, which the advisory names as affected")
        }
        Tier::Act if open.iter().any(|f| f.severity == "critical") => {
            format!("Rated critical, and {usage}")
        }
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
        assert_eq!(
            got,
            [
                ("dev-malware", Tier::Act),
                ("deep-exploited", Tier::Act),
                ("direct-critical", Tier::Act),
                ("direct-high", Tier::Used),
                ("deep-critical", Tier::Indirect),
                ("dev-critical", Tier::Dev),
            ]
        );

        s.dismissed.insert(dismiss_key("f", "npm", "direct-critical", "GHSA-3"), triage::dismissal("not_reachable", "Not reachable", 0, 0, None));
        assert_eq!(packages(&s).last().unwrap().tier, Tier::Dismissed);
    }

    #[test]
    fn reopens_a_dismissal_when_the_facts_get_worse() {
        let mut s = state(vec![pkg("a", "1.0.0", true, false)], vec![vuln("GHSA-1", &["CVE-1"], "high", "a", None)]);
        let basis = Basis { imported: false, called: false, kev: false, epss: None };
        s.dismissed.insert(dismiss_key("f", "npm", "a", "GHSA-1"), triage::dismissal("accepted", "Accepted risk", 30, now(), Some(basis)));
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
        assert_eq!(
            got,
            [
                ("high", Tier::Act, "Your code calls render, which the advisory names as affected"),
                ("crit", Tier::Used, "Your code imports it, but names none of the affected functions"),
                ("deep", Tier::Indirect, "Only needed by another dependency"),
            ]
        );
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
        s.health.insert("npm|a".into(), Health { latest: "3.1.0".into(), repo: "github.com/o/a".into(), ..Default::default() });
        let rows = packages(&s);
        let u = rows[0].upgrade.as_ref().unwrap();
        assert_eq!((u.kind, u.breaking, u.latest.as_deref(), u.notes.as_str()), ("major", true, Some("3.1.0"), "https://github.com/o/a/releases"));
    }

    #[test]
    fn keys_dismissals_by_folder_package_and_advisory() {
        assert_eq!(dismiss_key("f", "npm", "a", "GHSA-1"), "f|npm|a|GHSA-1");
    }
}
