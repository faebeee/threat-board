//! Keeps when each vulnerable package was first seen open and when it was fixed, so the board can say how long
//! findings stay open. The event log the briefings use forgets after 90 days; this keeps open findings as long as
//! they are open, and fixes for 400 days.
use crate::features::changes;
use crate::features::packages::{PackageRow, Tier};
use crate::shared::model::*;

/// How long fixes are kept for the time to fix.
const KEEP_DAYS: i64 = 400;

/// After a check: starts the clock for vulnerable packages that are newly open, keeps the most urgent tier each
/// reached, and moves those that are gone to `closed`. A dismissed package is not fixed and leaves without a record,
/// a project that was removed takes its packages along, and one that can't be read right now keeps them open.
pub fn track(s: &mut State, rows: &[PackageRow], at: i64) {
    if s.tracked_since == 0 {
        s.tracked_since = at;
    }
    for r in rows.iter().filter(|r| r.tier != Tier::Dismissed) {
        let path = r.installs.first().map(|i| i.lockfile.clone()).unwrap_or_default();
        let o = s.opened.entry(r.key.clone()).or_insert_with(|| Opened { at, folder_id: r.folder_id.clone(), tier: r.tier as u8, path: path.clone() });
        o.tier = o.tier.min(r.tier as u8);
        o.path = path;
    }
    let open: std::collections::HashSet<&str> = rows.iter().filter(|r| r.tier != Tier::Dismissed).map(|r| r.key.as_str()).collect();
    let dismissed: std::collections::HashSet<&str> = rows.iter().filter(|r| r.tier == Tier::Dismissed).map(|r| r.key.as_str()).collect();
    let exists = |id: &str| id == MACHINE || id == SOFTWARE || s.folders.iter().any(|f| f.id == id);
    let mut gone = vec![];
    let mut fixed = vec![];
    for (key, o) in s.opened.iter().filter(|(k, _)| !open.contains(k.as_str())) {
        if dismissed.contains(key.as_str()) || !exists(&o.folder_id) {
            gone.push(key.clone());
            continue;
        }
        let item = SeenItem { folder_id: o.folder_id.clone(), path: o.path.clone(), ..Default::default() };
        if changes::is_gone(s, key, &item) {
            gone.push(key.clone());
            fixed.push(Closed { key: key.clone(), folder_id: o.folder_id.clone(), tier: o.tier, opened: o.at, closed: at });
        }
    }
    for key in gone {
        s.opened.remove(&key);
    }
    s.closed.extend(fixed);
    s.closed.retain(|c| c.closed >= at - KEEP_DAYS * 86_400 && exists(&c.folder_id));
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use crate::features::packages::Install;

    /// A vulnerable npm package of the folder its key starts with, installed at 1.0.0, for the tests of this feature.
    pub(in crate::features::posture) fn row(key: &str, tier: Tier) -> PackageRow {
        PackageRow {
            key: key.into(),
            folder_id: key.split('|').next().unwrap_or_default().into(),
            ecosystem: "npm".into(),
            name: key.rsplit('|').next().unwrap_or_default().into(),
            tier,
            reason: String::new(),
            severity: "high".into(),
            exploited: false,
            malware: false,
            epss: None,
            direct: true,
            dev: false,
            traceable: false,
            installs: vec![Install { version: "1.0.0".into(), lockfile: "package-lock.json".into() }],
            imports: vec![],
            import_count: 0,
            fix: None,
            upgrade: None,
            unfixed: 0,
            advisories: vec![],
        }
    }

    #[test]
    fn times_findings_from_first_seen_to_fixed() {
        let mut s = State { folders: vec![Folder { id: "f".into(), baselined: true, last_scan: 1, ..Default::default() }], ..Default::default() };
        track(&mut s, &[row("f|npm|a", Tier::Indirect), row("f|npm|b", Tier::Used)], 100);
        assert_eq!(s.tracked_since, 100);
        track(&mut s, &[row("f|npm|a", Tier::Act), row("f|npm|b", Tier::Dismissed)], 200);
        assert_eq!((s.opened["f|npm|a"].at, s.opened["f|npm|a"].tier), (100, 0), "keeps the start and the worst tier");
        assert!(!s.opened.contains_key("f|npm|b"), "a dismissal is not a fix");
        track(&mut s, &[], 900);
        assert_eq!(s.closed, [Closed { key: "f|npm|a".into(), folder_id: "f".into(), tier: 0, opened: 100, closed: 900 }]);
        assert!(s.opened.is_empty());
    }

    #[test]
    fn keeps_findings_open_while_their_project_cannot_be_read() {
        let mut s = State { folders: vec![Folder { id: "f".into(), baselined: true, ..Default::default() }], ..Default::default() };
        track(&mut s, &[row("f|npm|a", Tier::Used)], 100);
        s.folders[0].error = Some("gone".into());
        track(&mut s, &[], 200);
        assert!(s.opened.contains_key("f|npm|a") && s.closed.is_empty());
        s.folders.clear();
        track(&mut s, &[], 300);
        assert!(s.opened.is_empty() && s.closed.is_empty(), "a removed project takes its findings along");
    }
}
