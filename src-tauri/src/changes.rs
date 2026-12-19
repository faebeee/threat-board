//! What is new, fixed or more urgent since the user last marked the board as seen.
use crate::board::{PackageRow, Tier};
use crate::model::*;
use crate::threats::{self, Risk};
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Changes {
    /// 0 until the first complete check.
    pub since: i64,
    pub new: Vec<Change>,
    pub worse: Vec<Change>,
    pub resolved: Vec<Change>,
}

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
            rank: threats::rank(r.severity),
            path: r.places.first().map(|p| p.path.clone()).unwrap_or_default(),
        };
        (r.key.clone(), item)
    });
    packages.chain(risks).collect()
}

pub fn diff(s: &State, rows: &[PackageRow], risks: &[Risk]) -> Changes {
    let Some(seen) = &s.seen else { return Changes::default() };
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
    let Some(f) = s.folders.iter().chain(machine.as_ref()).find(|f| f.id == item.folder_id) else { return false };
    if f.error.is_some() || !f.baselined {
        return false;
    }
    let unreadable = f.scan.lockfiles.iter().any(|l| l.path == item.path && l.package_count == 0 && l.warning.is_some());
    if unreadable || (key.contains("|risk|eol:") && s.cycles.is_empty()) {
        return false;
    }
    let Some((eco, name)) = key.strip_prefix(&format!("{}|", f.id)).and_then(|k| k.split_once('|')) else { return true };
    f.scan
        .packages
        .iter()
        .filter(|p| p.ecosystem == eco && p.name == name)
        .all(|p| s.matches.contains_key(&pkg_key(&p.ecosystem, &p.name, &p.version)))
}

/// Adds folders that were just checked for the first time to what the user has seen.
pub fn baseline(s: &mut State, fresh: &[String], items: &BTreeMap<String, SeenItem>) {
    if fresh.is_empty() {
        return;
    }
    let seen = s.seen.get_or_insert_with(|| Seen { at: now(), ..Default::default() });
    seen.items.extend(items.iter().filter(|(_, i)| fresh.contains(&i.folder_id)).map(|(k, i)| (k.clone(), i.clone())));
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
        s.folders[0].scan.packages = vec![Installed { ecosystem: "npm".into(), name: "a".into(), version: "2".into(), direct: true, dev: false, lockfile: "l".into(), via: vec![] }];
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
}
