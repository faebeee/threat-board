//! Who publishes your npm dependencies (README "Package health"). Two changes between the version before and the
//! installed one are how taken-over packages and stolen tokens show:
//!
//! - **A new maintainer**: the account that published the installed version was not a maintainer of the version
//!   before it.
//! - **Lost provenance**: the version before was published from CI with trusted publishing or a provenance
//!   attestation, and the installed one was not, so it came from someone's token.
//!
//! The version before comes from package health (deps.dev). The registry is asked about each version once, as who
//! published a version never changes. Only direct dependencies from the public npm registry are looked up.
use crate::features::releases::Private;
use crate::shared::findings::{AddRisk, Place};
use crate::shared::http::get_json;
use crate::shared::model::*;
use futures::{StreamExt, stream};
use reqwest::Client;
use serde_json::Value;
use std::collections::{BTreeSet, HashMap, HashSet};

const REGISTRY: &str = "https://registry.npmjs.org";
const MAX_PER_RUN: usize = 300;
/// A change in a version released this recently is more likely an attack still unnoticed.
const RECENT_DAYS: i64 = 30;

/// Names and versions go into a URL, so leave out anything that could change its path.
fn plain(s: &str) -> bool {
    !s.contains("..") && s.chars().all(|c| c.is_alphanumeric() || "@/-_.+".contains(c))
}

/// The version published before `version`, as package health found it.
fn previous<'a>(health: &'a HashMap<String, Health>, name: &str, version: &str) -> Option<&'a str> {
    health.get(&format!("npm|{name}"))?.previous.get(version).map(String::as_str).filter(|p| !p.is_empty())
}

/// Installed direct npm dependencies and the versions before them: (name, installed version, previous version).
fn pairs(s: &State) -> BTreeSet<(String, String, String)> {
    let machine = s.machine_folder();
    s.folders
        .iter()
        .chain(machine.as_ref())
        .filter(|f| s.checks(f, Check::PackageHealth))
        .flat_map(|f| &f.scan.packages)
        .filter(|p| p.direct && p.ecosystem == "npm")
        .filter_map(|p| Some((p.name.clone(), p.version.clone(), previous(&s.health, &p.name, &p.version)?.to_string())))
        .collect()
}

/// npm versions whose publisher is not known yet: of installed direct dependencies and of the versions before them.
/// Packages from private registries are left out, so their names never leave the computer.
pub fn wanted(s: &State, private: &Private) -> Vec<(String, String)> {
    let mut out = BTreeSet::new();
    for (name, version, before) in pairs(s) {
        if private.contains("npm", &name) || !plain(&name) {
            continue;
        }
        for v in [version, before] {
            if plain(&v) && !s.publishers.contains_key(&pkg_key("npm", &name, &v)) {
                out.insert((name.clone(), v));
            }
        }
    }
    out.into_iter().take(MAX_PER_RUN).collect()
}

/// Versions to ask the registry about now. Forgets publishers of versions no longer needed, and asks nothing
/// for projects package health is off for.
pub fn due(s: &mut State) -> Vec<(String, String)> {
    let keep: HashSet<String> = pairs(s).into_iter().flat_map(|(n, v, b)| [pkg_key("npm", &n, &v), pkg_key("npm", &n, &b)]).collect();
    s.publishers.retain(|k, _| keep.contains(k));
    let private = Private::read(s.folders.iter().map(|f| std::path::Path::new(&f.path)));
    wanted(s, &private)
}

/// Asks the npm registry who published each version. A version it could not answer for is left out, to be asked
/// again next time.
pub async fn lookup(c: &Client, versions: Vec<(String, String)>) -> HashMap<String, Publisher> {
    stream::iter(versions)
        .map(|(name, version)| async move {
            let url = format!("{REGISTRY}/{}/{version}", name.replace('/', "%2f"));
            let manifest = get_json(c.get(url)).await.ok()?;
            Some((pkg_key("npm", &name, &version), from_manifest(&manifest)))
        })
        .buffer_unordered(8)
        .filter_map(|x| async { x })
        .collect()
        .await
}

/// The publisher of a version, from its manifest in the npm registry.
pub fn from_manifest(v: &Value) -> Publisher {
    let user = &v["_npmUser"];
    let trusted = user["trustedPublisher"].is_object();
    Publisher {
        by: if trusted { String::new() } else { user["name"].as_str().unwrap_or_default().to_string() },
        trusted,
        provenance: v["dist"]["attestations"].is_object(),
        maintainers: v["maintainers"].as_array().into_iter().flatten().filter_map(|m| m["name"].as_str()).map(String::from).collect(),
    }
}

/// What changed in who published a version, compared with the version before it.
#[derive(Debug, Default, PartialEq)]
pub struct Change {
    /// The installed version was published by an account that was not a maintainer before.
    pub new_maintainer: bool,
    /// The version before came from CI with provenance; the installed one did not.
    pub lost_provenance: bool,
}

/// Compares the publisher of the installed version with that of the version before. None when nothing changed
/// that matters, or too little is known.
pub fn change(installed: &Publisher, before: &Publisher) -> Option<Change> {
    let new_maintainer = !installed.trusted
        && !installed.by.is_empty()
        && !before.maintainers.is_empty()
        && installed.by != before.by
        && !before.maintainers.contains(&installed.by);
    let lost_provenance = (before.trusted || before.provenance) && !(installed.trusted || installed.provenance);
    (new_maintainer || lost_provenance).then_some(Change { new_maintainer, lost_provenance })
}

/// The maintainer risks of one project's direct npm dependencies.
pub fn risks(s: &State, f: &Folder, today: i64, add: &mut AddRisk) {
    let mut seen = BTreeSet::new();
    for p in f.scan.packages.iter().filter(|p| p.direct && p.ecosystem == "npm") {
        if !seen.insert((p.name.as_str(), p.version.as_str())) {
            continue;
        }
        let Some(before) = previous(&s.health, &p.name, &p.version) else { continue };
        let installed_key = pkg_key("npm", &p.name, &p.version);
        let (Some(now), Some(then)) = (s.publishers.get(&installed_key), s.publishers.get(&pkg_key("npm", &p.name, before))) else {
            continue;
        };
        let Some(c) = change(now, then) else { continue };
        let released = s.releases.get(&installed_key).copied().filter(|t| *t > 1);
        let recent = released.is_some_and(|t| today - t <= RECENT_DAYS * 86_400);
        let (name, version) = (&p.name, &p.version);
        let title = match (c.new_maintainer, c.lost_provenance) {
            (true, true) => format!("{name} {version} came from a new maintainer, without provenance"),
            (true, false) => format!("{name} {version} was published by a new maintainer"),
            _ => format!("{name} {version} was published without provenance"),
        };
        let mut detail = vec![];
        if c.new_maintainer {
            detail.push(format!(
                "It was published by {}, who was not a maintainer of {before}, the version before it ({}).",
                now.by,
                then.maintainers.join(", ")
            ));
        }
        if c.lost_provenance {
            let from = if now.by.is_empty() { "an account's token".to_string() } else { format!("the account {}", now.by) };
            detail.push(format!("{before} was published from CI with a provenance attestation; {version} was published from {from} without one."));
        }
        detail.push(
            "Attackers who take over a package or steal a maintainer's token publish just like this. Often it is a planned handover or a manual release."
                .into(),
        );
        if recent {
            detail.push(format!("{version} is less than {RECENT_DAYS} days old, so a problem may not have been noticed yet."));
        }
        add(
            "maintainer",
            format!("npm|{name}@{version}"),
            if recent { "high" } else { "moderate" },
            title,
            detail.join(" "),
            format!(
                "Compare {version} with {before} before you rely on it (npm diff --diff={name}@{before} --diff={name}@{version}), and look for the change in the package's repository. If it checks out, dismiss this; if not, go back to {before}."
            ),
            vec![Place { path: p.lockfile.clone(), line: 0 }],
            crate::shared::naming::registry_url("npm", name, version),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn publisher(by: &str, maintainers: &[&str]) -> Publisher {
        Publisher { by: by.into(), maintainers: maintainers.iter().map(|m| m.to_string()).collect(), ..Default::default() }
    }

    #[test]
    fn reads_who_published_a_version() {
        let token = json!({"_npmUser": {"name": "eve", "email": "e@x"}, "maintainers": [{"name": "alice"}, {"name": "eve"}]});
        assert_eq!(from_manifest(&token), publisher("eve", &["alice", "eve"]));
        let ci =
            json!({"_npmUser": {"name": "GitHub Actions", "trustedPublisher": {"id": "github"}}, "dist": {"attestations": {"url": "u"}}, "maintainers": []});
        assert_eq!(from_manifest(&ci), Publisher { trusted: true, provenance: true, ..Default::default() });
        assert_eq!(from_manifest(&json!({})), Publisher::default());
    }

    #[test]
    #[ignore]
    fn live_publishers() {
        let c = crate::shared::http::client();
        let found = tauri::async_runtime::block_on(lookup(&c, vec![("react".into(), "19.0.0".into()), ("vite".into(), "7.0.0".into())]));
        println!("{found:?}");
        let react = &found[&pkg_key("npm", "react", "19.0.0")];
        assert!(!react.by.is_empty() && react.maintainers.contains(&react.by));
        assert!(found.contains_key(&pkg_key("npm", "vite", "7.0.0")));
    }

    #[test]
    fn notices_a_new_maintainer_and_lost_provenance() {
        let alice = publisher("alice", &["alice", "bob"]);
        assert_eq!(change(&publisher("bob", &["alice", "bob"]), &alice), None, "a co-maintainer");
        assert_eq!(change(&publisher("eve", &["eve"]), &alice), Some(Change { new_maintainer: true, lost_provenance: false }));
        assert_eq!(change(&publisher("eve", &[]), &publisher("", &[])), None, "too little is known");
        let ci = Publisher { trusted: true, provenance: true, maintainers: vec!["alice".into()], ..Default::default() };
        assert_eq!(change(&publisher("alice", &["alice"]), &ci), Some(Change { new_maintainer: false, lost_provenance: true }));
        assert_eq!(change(&publisher("eve", &["alice", "eve"]), &ci), Some(Change { new_maintainer: true, lost_provenance: true }));
        assert_eq!(change(&ci, &alice), None, "moving to trusted publishing is an improvement");
    }

    fn state() -> State {
        let pkg = |name: &str, version: &str, direct: bool| Installed {
            ecosystem: "npm".into(),
            name: name.into(),
            version: version.into(),
            direct,
            lockfile: "package-lock.json".into(),
            ..Default::default()
        };
        let mut s = State::default();
        s.folders.push(Folder { id: "f".into(), ..Default::default() });
        s.folders[0].scan.packages = vec![pkg("left", "2.0.0", true), pkg("@acme/x", "1.0.0", true), pkg("deep", "1.0.0", false)];
        let health = |installed: &str, before: &str| Health { previous: [(installed.to_string(), before.to_string())].into(), ..Default::default() };
        s.health.insert("npm|left".into(), health("2.0.0", "1.9.0"));
        s.health.insert("npm|@acme/x".into(), health("1.0.0", ""));
        s.health.insert("npm|deep".into(), health("1.0.0", "0.9.0"));
        s
    }

    #[test]
    fn asks_about_direct_dependencies_and_the_versions_before_them() {
        let mut s = state();
        assert_eq!(wanted(&s, &Private::default()), [("left".to_string(), "1.9.0".to_string()), ("left".into(), "2.0.0".into())]);
        s.publishers.insert(pkg_key("npm", "left", "1.9.0"), Publisher::default());
        s.publishers.insert(pkg_key("npm", "gone", "1.0.0"), Publisher::default());
        assert_eq!(due(&mut s), [("left".to_string(), "2.0.0".to_string())]);
        assert!(!s.publishers.contains_key(&pkg_key("npm", "gone", "1.0.0")), "forgets versions no longer installed");
        s.settings.package_health = false;
        assert!(due(&mut s).is_empty());
    }

    #[test]
    fn reports_a_changed_publisher_and_how_recent_it_is() {
        let mut s = state();
        s.publishers.insert(pkg_key("npm", "left", "1.9.0"), publisher("alice", &["alice"]));
        s.publishers.insert(pkg_key("npm", "left", "2.0.0"), publisher("eve", &["eve"]));
        let today = 100 * 86_400;
        let run = |s: &State| {
            let mut got = vec![];
            risks(s, &s.folders[0], today, &mut |kind, id, sev, title, detail, _, _, _| got.push((kind, id, sev, title, detail)));
            got
        };
        let got = run(&s);
        assert_eq!(got.len(), 1);
        let (kind, id, sev, title, detail) = &got[0];
        assert_eq!((*kind, id.as_str(), *sev, title.as_str()), ("maintainer", "npm|left@2.0.0", "moderate", "left 2.0.0 was published by a new maintainer"));
        assert!(detail.starts_with("It was published by eve, who was not a maintainer of 1.9.0, the version before it (alice)."), "{detail}");
        s.releases.insert(pkg_key("npm", "left", "2.0.0"), today - 3 * 86_400);
        assert_eq!(run(&s)[0].2, "high");
        s.publishers.insert(pkg_key("npm", "left", "2.0.0"), publisher("alice", &["alice"]));
        assert!(run(&s).is_empty());
    }
}
