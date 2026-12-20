//! Matching: which installed versions OSV knows advisories for, which advisory details need loading, and how
//! the answers are stored.
use super::advisories::{Matches, PARSER};
use crate::shared::model::*;
use crate::shared::naming::ACTIONS;
use std::collections::{HashMap, HashSet};

/// (ecosystem, name, version) of every installed package of every project and of this computer, once each.
pub fn installed(s: &State) -> Vec<(String, String, String)> {
    let machine = s.machine_folder();
    let unique: HashSet<_> =
        s.folders.iter().chain(machine.as_ref()).flat_map(|f| &f.scan.packages).map(|p| (p.ecosystem.clone(), p.name.clone(), p.version.clone())).collect();
    let mut list: Vec<_> = unique.into_iter().collect();
    list.sort();
    list
}

/// Advisory ids among the matches whose details are missing, changed since they were loaded, or were read by an
/// older parser.
pub fn stale(s: &State, matches: &Matches) -> Vec<String> {
    let wanted: HashMap<&str, &str> = matches.values().flatten().map(|(id, modified)| (id.as_str(), modified.as_str())).collect();
    let mut ids: Vec<String> = wanted
        .iter()
        .filter(|(id, modified)| s.vulns.get(**id).is_none_or(|v| v.modified.get(..19) != modified.get(..19) || v.parsed < PARSER))
        .map(|(id, _)| id.to_string())
        .collect();
    ids.sort();
    ids
}

/// Stores OSV's matches and the advisory details loaded for them, and forgets advisories no package matches any
/// more. Returns the CVE ids of the stored advisories, for the exploit predictions.
pub fn apply_matches(s: &mut State, matches: Matches, details: Vec<Vuln>) -> Vec<String> {
    let wanted: HashSet<String> = matches.values().flatten().map(|(id, _)| id.clone()).collect();
    s.vulns.retain(|id, _| wanted.contains(id));
    s.vulns.extend(details.into_iter().map(|v| (v.id.clone(), v)));
    s.matches = matches.into_iter().map(|(k, v)| (k, v.into_iter().map(|(id, _)| id).collect())).collect();
    filter_actions(s);
    let cves: HashSet<String> = s.vulns.values().filter_map(|v| v.cve().map(str::to_string)).collect();
    let mut cves: Vec<String> = cves.into_iter().collect();
    cves.sort();
    cves
}

/// Drops advisories of actions that don't concern the version in use, because OSV can't tell.
fn filter_actions(s: &mut State) {
    let prefix = format!("{}|", ACTIONS);
    let vulns = &s.vulns;
    for (key, ids) in s.matches.iter_mut().filter(|(k, _)| k.starts_with(&prefix)) {
        if let [eco, name, version] = key.splitn(3, '|').collect::<Vec<_>>()[..] {
            ids.retain(|id| vulns.get(id).is_some_and(|v| v.affects(eco, name, version)));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drops_action_advisories_for_other_versions() {
        let v = super::super::advisories::parse_vuln(&serde_json::json!({"id": "GHSA-x", "affected": [
            {"package": {"ecosystem": "GitHub Actions", "name": "a/b"}, "ranges": [{"type": "ECOSYSTEM", "events": [{"introduced": "4.0.0"}, {"fixed": "4.1.3"}]}]}]}));
        let mut s = State::default();
        s.vulns.insert("GHSA-x".into(), v);
        s.matches.insert("GitHub Actions|a/b|v3".into(), vec!["GHSA-x".into()]);
        s.matches.insert("GitHub Actions|a/b|v4.1.0".into(), vec!["GHSA-x".into()]);
        filter_actions(&mut s);
        assert!(s.matches["GitHub Actions|a/b|v3"].is_empty());
        assert_eq!(s.matches["GitHub Actions|a/b|v4.1.0"], ["GHSA-x"]);
    }

    #[test]
    fn loads_only_new_or_changed_advisories_and_forgets_the_rest() {
        let mut s = State::default();
        s.vulns.insert(
            "A".into(),
            Vuln { id: "A".into(), modified: "2026-01-01T00:00:00Z".into(), parsed: PARSER, aliases: vec!["CVE-1".into()], ..Default::default() },
        );
        s.vulns.insert("B".into(), Vuln { id: "B".into(), modified: "2026-01-01T00:00:00Z".into(), parsed: PARSER, ..Default::default() });
        s.vulns.insert("OLD".into(), Vuln { id: "OLD".into(), ..Default::default() });
        let matches: Matches = HashMap::from([(
            "npm|a|1.0.0".to_string(),
            vec![
                ("A".to_string(), "2026-01-01T00:00:00.5Z".to_string()),
                ("B".to_string(), "2026-02-01T00:00:00Z".to_string()),
                ("C".to_string(), String::new()),
            ],
        )]);
        assert_eq!(stale(&s, &matches), ["B", "C"]);
        let cves = apply_matches(&mut s, matches, vec![Vuln { id: "C".into(), aliases: vec!["CVE-3".into()], ..Default::default() }]);
        assert_eq!(cves, ["CVE-1", "CVE-3"]);
        assert!(!s.vulns.contains_key("OLD"));
        assert_eq!(s.matches["npm|a|1.0.0"], ["A", "B", "C"]);
    }

    #[test]
    fn lists_each_installed_version_once() {
        let p = |name: &str| Installed { ecosystem: "npm".into(), name: name.into(), version: "1".into(), ..Default::default() };
        let mut s = State::default();
        s.folders.push(Folder { scan: Scan { packages: vec![p("b"), p("a"), p("b")], ..Default::default() }, ..Default::default() });
        assert_eq!(installed(&s).iter().map(|x| x.1.as_str()).collect::<Vec<_>>(), ["a", "b"]);
    }
}
