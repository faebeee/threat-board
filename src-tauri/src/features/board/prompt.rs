//! A prompt for a coding agent (README "Prompt for your agent"): one project's open findings as Markdown, with what
//! the app knows about fixing each, and how to work. The user copies it; the app sends it nowhere.
use crate::features::fix;
use crate::features::packages::{self, PackageRow, Tier};
use crate::features::risks;
use crate::shared::findings::{Risk, rank};
use crate::shared::model::*;
use crate::shared::text::{lower_first, plural, short_day};
use serde::{Deserialize, Serialize};

/// The most vulnerable packages and the most other risks written out; the rest are only counted.
const MAX_ITEMS: usize = 30;
/// Places listed for one finding.
const MAX_PLACES: usize = 8;
/// Risks with nothing to change in the code: very new releases are only to watch for a few days, and past exposure
/// asks a person to replace credentials. Repository settings are changed on GitHub, and an endpoint's findings are
/// about a running server.
const NOT_FOR_AGENTS: &[&str] = &["release", "exposure", "repo", "endpoint"];

/// Which findings the prompt asks to fix.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
    /// Packages to act on now, and other risks rated critical or high.
    Urgent,
    /// Everything open, development-only packages and low risks included.
    All,
}

/// A prompt, with how many findings it covers so the window can say when there is nothing to fix.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPrompt {
    pub text: String,
    pub packages: usize,
    pub risks: usize,
}

/// The prompt that asks an agent to fix the open findings of one project. None for an unknown project.
pub fn prompt(s: &State, folder_id: &str, scope: Scope, at: i64) -> Option<AgentPrompt> {
    let folder = s.folders.iter().find(|f| f.id == folder_id)?;
    let rows: Vec<PackageRow> = packages::packages(s)
        .into_iter()
        .filter(|r| r.folder_id == folder.id && r.tier != Tier::Dismissed && (scope == Scope::All || r.tier == Tier::Act))
        .collect();
    let mut others: Vec<Risk> = risks::risks(s)
        .into_iter()
        .filter(|r| r.folder_id == folder.id && r.dismissed.is_none() && r.severity != "note" && !NOT_FOR_AGENTS.contains(&r.kind))
        .filter(|r| scope == Scope::All || rank(r.severity) <= rank("high"))
        .collect();
    others.sort_by_key(|r| rank(r.severity));
    let (n_packages, n_risks) = (rows.len(), others.len());

    let mut out = vec![format!("# Fix the security findings in {}", folder.name), String::new()];
    let place = match &folder.remote {
        Some(r) => {
            format!("the GitHub repository {} (branch {}). Work in your own clone of it", r.repo, if r.branch.is_empty() { "the default" } else { &r.branch })
        }
        None => format!("`{}`", folder.path),
    };
    out.push(format!(
        "Threat Board, a security scanner that runs on my computer, checked this project on {} and found {} and {} to fix. The project is {place}. Paths below are relative to its root.",
        short_day(if folder.last_scan > 0 { folder.last_scan } else { at }),
        plural(n_packages, "vulnerable package", "vulnerable packages"),
        plural(n_risks, "other risk", "other risks"),
    ));
    if n_packages + n_risks == 0 {
        out.extend([String::new(), "Nothing is open, so there is nothing to fix.".into()]);
        return Some(AgentPrompt { text: out.join("\n"), packages: 0, risks: 0 });
    }

    out.extend([String::new(), "## How to work".into(), String::new()]);
    out.extend(
        [
            "- Start a new git branch for these fixes. Do not push, publish or deploy anything.",
            "- Work from the top: the list is ordered by urgency.",
            "- Update packages with the project's own package manager, so that the manifest and the lockfile stay consistent. Never edit a lockfile by hand.",
            "- Prefer the smallest upgrade that fixes the advisory. When the fix is a major upgrade, read the release notes and change the code that the upgrade breaks.",
            "- When a vulnerable package comes in through another dependency, update the dependency named first in its chain to a release that pulls in a fixed version. Only if there is none, use the package manager's override (npm `overrides`, pnpm `pnpm.overrides`, yarn `resolutions`, Cargo `[patch]`).",
            "- Never print, copy or commit the value of a secret. A leaked secret must be revoked by me at its provider; you remove it from the code and load it from the environment instead.",
            "- After each fix, run the build and the tests. If a fix cannot be made safely, leave it and say why rather than forcing it.",
            "- Check your result: the vulnerable versions must be gone from every lockfile listed.",
            "- When you are done, list each finding below with what you changed, or why you left it.",
        ]
        .map(String::from),
    );

    if !rows.is_empty() {
        out.extend([String::new(), format!("## Vulnerable packages ({n_packages})")]);
        for (i, r) in rows.iter().take(MAX_ITEMS).enumerate() {
            package(s, folder, r, i + 1, &mut out);
        }
        more(&mut out, n_packages);
    }
    if !others.is_empty() {
        out.extend([String::new(), format!("## Other risks ({n_risks})")]);
        for (i, r) in others.iter().take(MAX_ITEMS).enumerate() {
            risk(r, i + 1, &mut out);
        }
        more(&mut out, n_risks);
    }
    Some(AgentPrompt { text: out.join("\n"), packages: n_packages, risks: n_risks })
}

fn tier(t: Tier) -> &'static str {
    match t {
        Tier::Act => "act now",
        Tier::Used => "used by your code",
        Tier::Indirect => "indirect dependency",
        Tier::Dev => "development only",
        Tier::Dismissed => "set aside",
    }
}

fn package(s: &State, folder: &Folder, r: &PackageRow, n: usize, out: &mut Vec<String>) {
    let mut versions: Vec<&str> = r.installs.iter().map(|i| i.version.as_str()).collect();
    versions.dedup();
    out.extend([String::new(), format!("### {n}. {} {} ({}): {}, {}", r.name, versions.join(", "), r.ecosystem, r.severity, tier(r.tier)), String::new()]);
    out.push(format!("- Why it matters: {}", lower_first(&r.reason)));
    if r.malware {
        out.push("- This is a **malicious package**. Remove it. Assume that every secret this project's code, CI or developer machines could read is compromised, and list those secrets for me to replace.".into());
    }
    for a in r.advisories.iter().filter(|a| a.tier != Tier::Dismissed) {
        let id = match &a.cve {
            Some(c) => format!("{} ({c})", a.id),
            None => a.id.clone(),
        };
        let fixed = a.fix.as_deref().map_or(" No fixed version yet.".to_string(), |f| format!(" Fixed in {f}."));
        out.push(format!("- Advisory {id}, {}: {}.{fixed}", a.severity, a.summary.trim_end_matches('.')));
        if let Some(reach) = &a.reach {
            if reach.calls.is_empty() {
                out.push(format!("  The code that imports it names none of the affected functions ({}).", reach.symbols.join(", ")));
            } else {
                let calls: Vec<String> = reach.calls.iter().take(MAX_PLACES).map(|c| format!("`{}` in {}:{}", c.symbol, c.path, c.line)).collect();
                out.push(format!("  Your code calls affected functions: {}.", calls.join(", ")));
            }
        }
    }
    let mut lockfiles: Vec<String> = vec![];
    for i in &r.installs {
        let via = folder.scan.packages.iter().find(|p| p.name == r.name && p.version == i.version && p.lockfile == i.lockfile).map(|p| &p.via);
        let chain = match via {
            Some(v) if !v.is_empty() => format!(", pulled in by `{} › {}`", v.join(" › "), r.name),
            _ if r.direct => ", declared by the project".into(),
            _ => String::new(),
        };
        let line = format!("{} ({}{chain})", i.lockfile, i.version);
        if !lockfiles.contains(&line) {
            lockfiles.push(line);
        }
    }
    out.push(format!("- Installed in: {}", lockfiles.join("; ")));
    if !r.imports.is_empty() {
        let places: Vec<String> = r.imports.iter().filter(|i| !i.test).take(MAX_PLACES).map(|i| format!("{}:{}", i.path, i.line)).collect();
        if !places.is_empty() {
            out.push(format!("- Imported in: {}{}", places.join(", "), if r.import_count > places.len() { " and more" } else { "" }));
        }
    }
    match (&r.fix, &r.upgrade) {
        (Some(_), Some(u)) => {
            let breaking = if u.breaking { ", which semver allows to break things" } else { "" };
            out.push(format!("- Fix: update to {} or later, a {} upgrade from {}{breaking}. Release notes: {}", u.to, u.kind, u.from, u.notes));
        }
        (Some(f), None) => out.push(format!("- Fix: update to {f} or later.")),
        (None, _) if r.malware => {}
        (None, _) => out.push(format!(
            "- Fix: no fixed version is published. Check whether the vulnerable code can be reached here; if it can, replace {} or remove the code that needs it, and tell me what you chose.",
            r.name
        )),
    }
    let (steps, tests) = fix::for_package(s, r).shown();
    if !steps.is_empty() {
        out.push(format!("- Suggested command: `{}`", steps.join(" && ")));
    }
    if let Some(t) = tests {
        out.push(format!("- Tests: `{t}`"));
    }
}

fn risk(r: &Risk, n: usize, out: &mut Vec<String>) {
    out.extend([String::new(), format!("### {n}. {}: {}", r.title, r.severity), String::new()]);
    out.push(format!("- What: {}", r.detail));
    if !r.places.is_empty() {
        let places: Vec<String> =
            r.places.iter().take(MAX_PLACES).map(|p| if p.line > 0 { format!("{}:{}", p.path, p.line) } else { p.path.clone() }).collect();
        let rest = r.places.len().saturating_sub(MAX_PLACES);
        out.push(format!("- Where: {}{}", places.join(", "), if rest > 0 { format!(" and {rest} more") } else { String::new() }));
    }
    out.push(format!("- What to do: {}", r.advice));
    if !r.url.is_empty() {
        out.push(format!("- More: {}", r.url));
    }
}

fn more(out: &mut Vec<String>, total: usize) {
    if total > MAX_ITEMS {
        out.extend([String::new(), format!("And {} more, which Threat Board lists. Fix the ones above first.", total - MAX_ITEMS)]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> State {
        let pkg = |name: &str, version: &str, direct: bool, via: &[&str]| Installed {
            ecosystem: "npm".into(),
            name: name.into(),
            version: version.into(),
            direct,
            lockfile: "package-lock.json".into(),
            via: via.iter().map(|v| v.to_string()).collect(),
            ..Default::default()
        };
        let vuln = |id: &str, severity: &str, name: &str, fixed: Option<&str>| Vuln {
            id: id.into(),
            aliases: vec![format!("CVE-{id}")],
            summary: format!("Problem in {name}."),
            severity: severity.into(),
            affected: vec![Affected { ecosystem: "npm".into(), name: name.into(), ranges: vec![("0".into(), fixed.map(String::from))], ..Default::default() }],
            ..Default::default()
        };
        let mut s = State::default();
        let packages = vec![pkg("lodash", "4.17.15", true, &[]), pkg("qs", "6.0.0", false, &["express"]), pkg("left-pad", "1.0.0", false, &["a"])];
        s.folders.push(Folder { id: "f".into(), name: "shop".into(), path: "/work/shop".into(), last_scan: 86_400, ..Default::default() });
        s.folders[0].scan.packages = packages;
        s.folders[0].scan.threats.secrets.push(Secret { rule: "Stripe key".into(), path: ".env".into(), line: 3, ..Default::default() });
        for v in [vuln("1", "critical", "lodash", Some("4.17.21")), vuln("2", "moderate", "qs", Some("6.2.0")), vuln("3", "low", "left-pad", None)] {
            let p = &v.affected[0].name;
            let version = s.folders[0].scan.packages.iter().find(|x| &x.name == p).unwrap().version.clone();
            s.matches.insert(pkg_key("npm", p, &version), vec![v.id.clone()]);
            s.vulns.insert(v.id.clone(), v);
        }
        s.epss.insert("CVE-1".into(), 0.9);
        s
    }

    #[test]
    fn asks_to_fix_every_open_finding_with_what_is_known() {
        let mut s = state();
        s.releases.insert(pkg_key("npm", "lodash", "4.17.15"), now() - 3600);
        let p = prompt(&s, "f", Scope::All, 2 * 86_400).unwrap();
        let t = &p.text;
        assert_eq!((p.packages, p.risks), (3, 1), "{t}");
        assert!(t.starts_with("# Fix the security findings in shop\n\nThreat Board, a security scanner"), "{t}");
        assert!(t.contains("found 3 vulnerable packages and 1 other risk to fix. The project is `/work/shop`."), "{t}");
        assert!(t.contains("## How to work"), "{t}");
        assert!(t.contains("### 1. lodash 4.17.15 (npm): critical, act now"), "{t}");
        assert!(t.contains("- Advisory 1 (CVE-1), critical: Problem in lodash. Fixed in 4.17.21."), "{t}");
        assert!(t.contains("- Installed in: package-lock.json (4.17.15, declared by the project)"), "{t}");
        assert!(t.contains("package-lock.json (6.0.0, pulled in by `express › qs`)"), "{t}");
        assert!(t.contains("Fix: no fixed version is published."), "{t}");
        assert!(t.contains("## Other risks (1)"), "{t}");
        assert!(t.find("lodash").unwrap() < t.find("### 2. qs").unwrap(), "most urgent first");
        assert!(!t.contains("is very new"), "a new release is only to watch: {t}");
    }

    #[test]
    fn keeps_to_urgent_findings_when_asked() {
        let s = state();
        let p = prompt(&s, "f", Scope::Urgent, 0).unwrap();
        assert_eq!(p.packages, 1, "{}", p.text);
        assert!(!p.text.contains("qs"));
    }

    #[test]
    fn leaves_out_what_was_set_aside_and_says_when_nothing_is_open() {
        let mut s = state();
        s.matches.clear();
        s.folders[0].scan.threats.secrets.clear();
        let p = prompt(&s, "f", Scope::All, 0).unwrap();
        assert_eq!((p.packages, p.risks), (0, 0));
        assert!(p.text.ends_with("Nothing is open, so there is nothing to fix."), "{}", p.text);
        assert!(prompt(&s, "nope", Scope::All, 0).is_none());
    }

    #[test]
    fn tells_where_to_work_on_a_github_repository() {
        let mut s = state();
        s.folders[0].remote = Some(Remote { repo: "acme/shop".into(), branch: "main".into(), ..Default::default() });
        let p = prompt(&s, "f", Scope::Urgent, 0).unwrap();
        assert!(p.text.contains("The project is the GitHub repository acme/shop (branch main). Work in your own clone of it."), "{}", p.text);
    }
}
