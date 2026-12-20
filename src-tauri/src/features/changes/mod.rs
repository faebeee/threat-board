//! What is new, fixed or more urgent since the user last marked the board as seen.
use crate::features::packages::{PackageRow, Tier};
use crate::shared::findings::{self, Risk};
use crate::shared::model::*;
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};

/// What changed since the user last marked the board as seen.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Changes {
    /// 0 until the first complete check.
    pub since: i64,
    pub new: Vec<Change>,
    pub worse: Vec<Change>,
    pub resolved: Vec<Change>,
}

/// A finding that is new, got worse or was resolved.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    /// Key of the package row or risk
    pub key: String,
    pub risk: bool,
    #[serde(flatten)]
    pub item: SeenItem,
}

/// Everything that is open now. Notes such as install scripts are inventory, not findings.
pub fn items(rows: &[PackageRow], risks: &[Risk]) -> BTreeMap<String, SeenItem> {
    let packages = rows.iter().filter(|r| r.tier != Tier::Dismissed).map(|r| {
        let worst = r.advisories.iter().find(|a| a.dismissed.is_none());
        let item = SeenItem {
            folder_id: r.folder_id.clone(),
            title: format!("{} {}", r.name, r.installs.first().map_or("", |i| &i.version)),
            detail: worst.map(|a| a.summary.clone()).unwrap_or_default(),
            rank: r.tier as u8,
            path: r.installs.first().map(|i| i.lockfile.clone()).unwrap_or_default(),
        };
        (r.key.clone(), item)
    });
    let risks = risks.iter().filter(|r| r.dismissed.is_none() && r.severity != "note").map(|r| {
        let item = SeenItem {
            folder_id: r.folder_id.clone(),
            title: r.title.clone(),
            detail: r.detail.clone(),
            rank: findings::rank(r.severity),
            path: r.places.first().map(|p| p.path.clone()).unwrap_or_default(),
        };
        (r.key.clone(), item)
    });
    packages.chain(risks).collect()
}

/// Compares the open findings with what the user has seen. Folders that were never fully checked are left out, so
/// that a new project does not look like a flood of new findings.
pub fn diff(s: &State, rows: &[PackageRow], risks: &[Risk]) -> Changes {
    let Some(seen) = &s.seen else {
        return Changes::default();
    };
    let now = items(rows, risks);
    let mut out = Changes { since: seen.at, ..Default::default() };
    let machine = s.machine_folder();
    let baselined: HashSet<&str> = s.folders.iter().chain(machine.as_ref()).filter(|f| f.baselined).map(|f| f.id.as_str()).collect();
    let change = |key: &String, item: &SeenItem| Change { key: key.clone(), risk: key.contains("|risk|"), item: item.clone() };

    for (key, item) in now.iter().filter(|(_, i)| baselined.contains(i.folder_id.as_str())) {
        match seen.items.get(key) {
            None => out.new.push(change(key, item)),
            Some(old) if item.rank < old.rank => out.worse.push(change(key, item)),
            _ => {}
        }
    }
    let dismissed = dismissed(rows, risks);
    for (key, item) in seen.items.iter().filter(|(k, _)| !now.contains_key(*k) && !dismissed.contains(k.as_str())) {
        // A very new release grows old by itself; that is no news.
        if !key.contains("|risk|release:") && is_gone(s, key, item) {
            out.resolved.push(change(key, item));
        }
    }
    for list in [&mut out.new, &mut out.worse, &mut out.resolved] {
        list.sort_by(|a, b| (a.item.rank, &a.item.title).cmp(&(b.item.rank, &b.item.title)));
    }
    out
}

/// Keys of findings the user dismissed: they left the list, but were not fixed.
pub fn dismissed<'a>(rows: &'a [PackageRow], risks: &'a [Risk]) -> HashSet<&'a str> {
    rows.iter()
        .filter(|r| r.tier == Tier::Dismissed)
        .map(|r| r.key.as_str())
        .chain(risks.iter().filter(|r| r.dismissed.is_some()).map(|r| r.key.as_str()))
        .collect()
}

/// Tells "fixed" from "can't be checked right now".
/// This computer counts while its check is on; with it off, nothing there was looked at.
pub fn is_gone(s: &State, key: &str, item: &SeenItem) -> bool {
    let machine = s.machine_folder();
    let Some(f) = s.folders.iter().chain(machine.as_ref()).find(|f| f.id == item.folder_id) else {
        return false;
    };
    if f.error.is_some() || !f.baselined {
        return false;
    }
    let unreadable = f.scan.lockfiles.iter().any(|l| l.path == item.path && l.package_count == 0 && l.warning.is_some());
    if unreadable || (key.contains("|risk|eol:") && s.cycles.is_empty()) {
        return false;
    }
    let Some((eco, name)) = key.strip_prefix(&format!("{}|", f.id)).and_then(|k| k.split_once('|')) else {
        return true;
    };
    f.scan.packages.iter().filter(|p| p.ecosystem == eco && p.name == name).all(|p| s.matches.contains_key(&pkg_key(&p.ecosystem, &p.name, &p.version)))
}

/// Adds folders that were just checked for the first time to what the user has seen.
pub fn baseline(s: &mut State, fresh: &[String], items: &BTreeMap<String, SeenItem>) {
    if fresh.is_empty() {
        return;
    }
    let seen = s.seen.get_or_insert_with(|| Seen { at: now(), ..Default::default() });
    seen.items.extend(items.iter().filter(|(_, i)| fresh.contains(&i.folder_id)).map(|(k, i)| (k.clone(), i.clone())));
}

/// Folders whose findings are not news yet, because they were never fully checked. This computer counts as one.
pub fn quiet(s: &State) -> HashSet<String> {
    let mut quiet: HashSet<String> = s.folders.iter().filter(|f| !f.baselined).map(|f| f.id.clone()).collect();
    if !s.machine.baselined {
        quiet.insert(MACHINE.into());
    }
    quiet
}

/// What to notify about after a check: how many urgent findings are new, and the first one's text.
#[derive(Debug, PartialEq)]
pub struct Notice {
    pub count: usize,
    pub first: String,
}

/// Settles a finished check: remembers which urgent findings (act-now advisories, open critical and high risks)
/// the user was told about, and marks folders that were fully checked for the first time as baselined, adding
/// their findings to what was seen. Returns the notice to show, if any: none for quiet folders, none when
/// notifications are off, and none right after an update, when the app may know findings it did not look for before.
pub fn settle(s: &mut State, rows: &[PackageRow], risks: &[Risk], quiet: &HashSet<String>) -> Option<Notice> {
    let mut urgent: Vec<(String, String, String)> = rows
        .iter()
        .flat_map(|r| {
            r.advisories
                .iter()
                .filter(|a| a.tier == Tier::Act)
                .map(|a| (format!("{}|{}", r.key, a.id), r.folder_id.clone(), format!("{}: {}", r.name, a.summary)))
        })
        .collect();
    let serious = risks.iter().filter(|r| r.dismissed.is_none() && matches!(r.severity, "critical" | "high"));
    urgent.extend(serious.map(|r| (r.key.clone(), r.folder_id.clone(), r.title.clone())));
    let upgraded = s.seen.is_none();
    let fresh: Vec<&(String, String, String)> = urgent.iter().filter(|(key, folder, _)| !s.notified.contains(key) && !quiet.contains(folder)).collect();
    let notice = (s.settings.notifications && !fresh.is_empty() && !upgraded).then(|| Notice { count: fresh.len(), first: fresh[0].2.clone() });
    s.notified = urgent.iter().map(|(k, ..)| k.clone()).collect();

    let checked: Vec<String> = s
        .folders
        .iter()
        .filter(|f| f.last_scan > 0 && f.scan.packages.iter().all(|p| s.matches.contains_key(&pkg_key(&p.ecosystem, &p.name, &p.version))))
        .map(|f| f.id.clone())
        .collect();
    let mut first: Vec<String> = s.folders.iter().filter(|f| checked.contains(&f.id) && (upgraded || !f.baselined)).map(|f| f.id.clone()).collect();
    for f in s.folders.iter_mut().filter(|f| checked.contains(&f.id)) {
        f.baselined = true;
    }
    let machine_checked = s.machine.scanned > 0 && s.machine.packages.iter().all(|p| s.matches.contains_key(&pkg_key(&p.ecosystem, &p.name, &p.version)));
    if machine_checked && (upgraded || !s.machine.baselined) {
        s.machine.baselined = true;
        first.push(MACHINE.into());
    }
    baseline(s, &first, &items(rows, risks));
    notice
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_fixed_from_unreadable() {
        let item = |title: &str, rank| SeenItem { folder_id: "f".into(), title: title.into(), rank, path: "l".into(), ..Default::default() };
        let mut s = State {
            folders: vec![Folder { id: "f".into(), baselined: true, ..Default::default() }],
            seen: Some(Seen { at: 5, items: [("f|npm|a".to_string(), item("a", 2)), ("f|risk|release:npm|b@1".into(), item("b", 3))].into() }),
            ..Default::default()
        };
        let d = diff(&s, &[], &[]);
        assert_eq!((d.since, d.new.len(), d.resolved.len(), d.resolved[0].item.title.as_str()), (5, 0, 1, "a"));

        // The new version is installed but not checked yet.
        s.folders[0].scan.packages =
            vec![Installed { ecosystem: "npm".into(), name: "a".into(), version: "2".into(), direct: true, dev: false, lockfile: "l".into(), via: vec![] }];
        assert!(diff(&s, &[], &[]).resolved.is_empty());
        s.matches.insert("npm|a|2".into(), vec![]);
        assert_eq!(diff(&s, &[], &[]).resolved.len(), 1);
        s.folders[0].scan.lockfiles = vec![Lockfile { path: "l".into(), ecosystem: "npm".into(), package_count: 0, warning: Some("broken".into()) }];
        assert!(diff(&s, &[], &[]).resolved.is_empty());
    }

    #[test]
    fn counts_this_computer_while_its_check_is_on() {
        let item = SeenItem { folder_id: MACHINE.into(), title: "lodash 4.17.20".into(), rank: 2, ..Default::default() };
        let mut s = State {
            machine: Machine { scanned: 1, baselined: true, ..Default::default() },
            seen: Some(Seen { at: 5, items: [(format!("{MACHINE}|npm|lodash"), item)].into() }),
            ..Default::default()
        };
        assert_eq!(diff(&s, &[], &[]).resolved.len(), 1, "updated globally, so it is fixed");
        s.settings.machine = false;
        assert!(diff(&s, &[], &[]).resolved.is_empty(), "nothing was checked, so nothing is fixed");
    }

    #[test]
    fn new_folders_start_as_seen() {
        let i = |f: &str| SeenItem { folder_id: f.into(), ..Default::default() };
        let items: BTreeMap<_, _> = [("f|npm|a".to_string(), i("f")), ("g|npm|a".to_string(), i("g"))].into();
        let mut s = State::default();
        baseline(&mut s, &[], &items);
        assert!(s.seen.is_none());
        baseline(&mut s, &["g".into()], &items);
        assert_eq!(s.seen.unwrap().items.keys().collect::<Vec<_>>(), ["g|npm|a"]);
    }

    #[test]
    fn notifies_once_about_new_urgent_findings_of_known_folders() {
        let risk = |key: &str, severity: &'static str| Risk {
            key: key.into(),
            id: key.into(),
            folder_id: "f".into(),
            kind: "secret",
            severity,
            title: format!("title {key}"),
            detail: String::new(),
            advice: String::new(),
            places: vec![],
            url: String::new(),
            dismissed: None,
            review: None,
            reopened: None,
            fixable: false,
        };
        let mut s = State { folders: vec![Folder { id: "f".into(), last_scan: 1, ..Default::default() }], ..Default::default() };
        let risks = vec![risk("f|risk|a", "critical"), risk("f|risk|b", "low")];
        // First check: the folder is new, so nothing is news, and it becomes baselined.
        let q = quiet(&s);
        assert!(q.contains("f") && q.contains(MACHINE));
        assert_eq!(settle(&mut s, &[], &risks, &q), None);
        assert!(s.folders[0].baselined && s.seen.is_some());
        // A new critical risk afterwards is news, once.
        let more = vec![risk("f|risk|a", "critical"), risk("f|risk|c", "high")];
        let q = quiet(&s);
        assert_eq!(settle(&mut s, &[], &more, &q), Some(Notice { count: 1, first: "title f|risk|c".into() }));
        assert_eq!(settle(&mut s, &[], &more, &q), None);
        s.settings.notifications = false;
        let again = vec![risk("f|risk|d", "high")];
        assert_eq!(settle(&mut s, &[], &again, &q), None);
    }
}
