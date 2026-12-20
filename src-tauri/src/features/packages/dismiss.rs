//! Setting findings aside: the decision, and the facts of the day it is recorded with, so that the finding opens
//! again when they get worse.
use super::ranking::packages;
use crate::shared::model::*;
use crate::shared::triage;
use serde::Deserialize;

/// How a finding is set aside. No reason restores it.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Decision {
    pub reason: Option<String>,
    /// not_reachable | mitigated | wrong_match | accepted | planned | other
    #[serde(default)]
    pub status: String,
    /// 0 for no review date.
    #[serde(default)]
    pub review_days: i64,
}

/// Dismisses, or restores, advisories of one package row, or one risk when `row_key` is `<folder>|risk`.
pub fn dismiss(s: &mut State, row_key: &str, advisories: &[String], decision: &Decision, at: i64) {
    let rows = if decision.reason.is_some() && !row_key.ends_with("|risk") { packages(s) } else { vec![] };
    let row = rows.iter().find(|r| r.key == row_key);
    for advisory in advisories {
        let key = format!("{row_key}|{advisory}");
        let Some(reason) = &decision.reason else {
            s.dismissed.remove(&key);
            continue;
        };
        let basis = row.and_then(|r| {
            let f = r.advisories.iter().find(|a| &a.id == advisory)?;
            let called = f.reach.as_ref().is_some_and(|x| !x.calls.is_empty());
            Some(Basis { imported: r.imports.iter().any(|i| !i.test), called, kev: f.kev.is_some(), epss: f.epss })
        });
        s.dismissed.insert(key, triage::dismissal(&decision.status, reason, decision.review_days, at, basis));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_the_facts_of_the_day_and_restores() {
        let mut s = State::default();
        let p = Installed { ecosystem: "npm".into(), name: "a".into(), version: "1.0.0".into(), direct: true, ..Default::default() };
        s.folders.push(Folder { id: "f".into(), scan: Scan { packages: vec![p], ..Default::default() }, ..Default::default() });
        s.matches.insert(pkg_key("npm", "a", "1.0.0"), vec!["GHSA-1".into()]);
        let affected = Affected { ecosystem: "npm".into(), name: "a".into(), ranges: vec![("0".into(), None)], ..Default::default() };
        s.vulns.insert(
            "GHSA-1".into(),
            Vuln { id: "GHSA-1".into(), aliases: vec!["CVE-1".into()], severity: "high".into(), affected: vec![affected], ..Default::default() },
        );
        s.kev.insert("CVE-1".into(), Kev::default());
        let accept = Decision { reason: Some("Accepted risk".into()), status: "accepted".into(), review_days: 30 };
        dismiss(&mut s, "f|npm|a", &["GHSA-1".into()], &accept, 100);
        let d = &s.dismissed["f|npm|a|GHSA-1"];
        assert_eq!((d.reason.as_str(), d.status.as_str(), d.review), ("Accepted risk", "accepted", 100 + 30 * 86_400));
        assert!(d.basis.as_ref().is_some_and(|b| b.kev && !b.imported));

        dismiss(&mut s, "f|risk", &["secret:x".into()], &accept, 100);
        assert!(s.dismissed["f|risk|secret:x"].basis.is_none());

        let restore = Decision { reason: None, status: String::new(), review_days: 0 };
        dismiss(&mut s, "f|npm|a", &["GHSA-1".into()], &restore, 200);
        assert!(!s.dismissed.contains_key("f|npm|a|GHSA-1"));
    }
}
