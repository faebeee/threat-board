//! Each project's threat level over time (DESIGN_SPEC.md §16.13 "Threat level over time").
//!
//! After every check the level of each checked project is worked out from its open findings and risks, the same way
//! as the overview's gauge but without the news, and a point is kept whenever the level or the counts change. The
//! history starts with the first check that records it: the event log keeps too little to work older levels back.
use crate::board::{PackageRow, Tier};
use crate::model::*;
use crate::threats::Risk;
use serde::{Deserialize, Serialize};

/// Points older than this are dropped.
const KEEP_DAYS: i64 = 400;
/// At most this many points per project.
const MAX_POINTS: usize = 2000;

/// A project's threat level from one check on, until the next point.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LevelPoint {
    pub at: i64,
    /// severe | elevated | guarded | clear
    pub level: String,
    /// The reason for the level, as the gauge writes it.
    pub why: String,
    /// Open vulnerable packages to act on now.
    pub act: u32,
    /// Open vulnerable packages by severity; unknown counts as low.
    pub critical: u32,
    pub high: u32,
    pub moderate: u32,
    pub low: u32,
}

impl LevelPoint {
    /// Whether nothing but the time differs.
    fn same(&self, other: &LevelPoint) -> bool {
        LevelPoint { at: 0, why: String::new(), ..self.clone() } == LevelPoint { at: 0, why: String::new(), ..other.clone() }
    }
}

/// The kept points of one project, oldest first.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LevelHistory {
    pub folder_id: String,
    pub points: Vec<LevelPoint>,
}

/// The level of one project's open findings and risks, from the most to the least urgent reason.
pub fn level(rows: &[&PackageRow], risks: &[&Risk], at: i64) -> LevelPoint {
    let open: Vec<&&PackageRow> = rows.iter().filter(|r| r.tier != Tier::Dismissed).collect();
    let risks: Vec<&&Risk> = risks.iter().filter(|r| r.dismissed.is_none()).collect();
    let count = |s: &[&str]| open.iter().filter(|r| s.contains(&r.severity.as_str())).count() as u32;
    let act: Vec<&&&PackageRow> = open.iter().filter(|r| r.tier == Tier::Act).collect();
    let mut point = LevelPoint {
        at,
        act: act.len() as u32,
        critical: count(&["critical"]),
        high: count(&["high"]),
        moderate: count(&["moderate"]),
        low: open.len() as u32 - count(&["critical", "high", "moderate"]),
        ..Default::default()
    };
    let plural = |n: usize, one: &str, many: &str| format!("{n} {}", if n == 1 { one } else { many });
    let (level, why) = if let Some(r) = act.iter().find(|r| r.direct && !r.dev && (r.exploited || r.malware)) {
        let remove = r.malware && (r.ecosystem != "GitHub Actions" || r.fix.is_none());
        let what = if remove { "malicious package" } else if r.malware { "compromised by attackers" } else { "exploited in attacks" };
        ("severe", format!("{}: {what}, used directly", r.name))
    } else if !act.is_empty() {
        ("elevated", format!("{} action", plural(act.len(), "package needs", "packages need")))
    } else if let Some(r) = risks.iter().find(|r| matches!(r.severity, "critical" | "high")) {
        ("elevated", r.title.clone())
    } else if let Some(r) = open.iter().find(|r| matches!(r.severity.as_str(), "critical" | "high")) {
        ("elevated", format!("{}: {} vulnerability", r.name, r.severity))
    } else if !open.is_empty() {
        ("guarded", format!("{} open", plural(open.len(), "lower-risk finding", "lower-risk findings")))
    } else if let n @ 1.. = risks.iter().filter(|r| r.severity == "moderate").count() {
        ("guarded", format!("{} to look at", plural(n, "other risk", "other risks")))
    } else {
        ("clear", "No open findings".to_string())
    };
    point.level = level.into();
    point.why = why;
    point
}

/// Adds a point for every project whose packages were all checked, when its level or counts changed since the last
/// one, and forgets projects that were removed.
pub fn record(s: &mut State, rows: &[PackageRow], risks: &[Risk], at: i64) {
    let checked: Vec<String> = s
        .folders
        .iter()
        .filter(|f| f.last_scan > 0 && f.scan.packages.iter().all(|p| s.matches.contains_key(&pkg_key(&p.ecosystem, &p.name, &p.version))))
        .map(|f| f.id.clone())
        .collect();
    for id in checked {
        let mine: Vec<&PackageRow> = rows.iter().filter(|r| r.folder_id == id).collect();
        let theirs: Vec<&Risk> = risks.iter().filter(|r| r.folder_id == id).collect();
        let point = level(&mine, &theirs, at);
        let points = s.levels.entry(id).or_default();
        if points.last().is_none_or(|last| !last.same(&point)) {
            points.push(point);
        }
        points.retain(|p| p.at >= at - KEEP_DAYS * 86_400);
        let extra = points.len().saturating_sub(MAX_POINTS);
        points.drain(..extra);
    }
    let folders: Vec<String> = s.folders.iter().map(|f| f.id.clone()).collect();
    s.levels.retain(|id, _| folders.contains(id));
}

/// Every project's kept points, in the order of the projects.
pub fn list(s: &State) -> Vec<LevelHistory> {
    s.folders
        .iter()
        .map(|f| LevelHistory { folder_id: f.id.clone(), points: s.levels.get(&f.id).cloned().unwrap_or_default() })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(name: &str, tier: Tier, severity: &str) -> PackageRow {
        PackageRow {
            key: format!("f|npm|{name}"),
            folder_id: "f".into(),
            ecosystem: "npm".into(),
            name: name.into(),
            tier,
            reason: String::new(),
            severity: severity.into(),
            exploited: false,
            malware: false,
            epss: None,
            direct: true,
            dev: false,
            traceable: false,
            installs: vec![],
            imports: vec![],
            import_count: 0,
            fix: None,
            upgrade: None,
            unfixed: 0,
            advisories: vec![],
        }
    }

    fn risk(severity: &'static str, dismissed: Option<&str>) -> Risk {
        Risk {
            key: "f|risk|secret:1".into(),
            id: "secret:1".into(),
            folder_id: "f".into(),
            kind: "secret",
            severity,
            title: "AWS key in .env".into(),
            detail: String::new(),
            advice: String::new(),
            places: vec![],
            url: String::new(),
            dismissed: dismissed.map(String::from),
            review: None,
            reopened: None,
            fixable: false,
        }
    }

    #[test]
    fn levels_follow_the_most_urgent_reason() {
        let exploited = PackageRow { exploited: true, ..row("next", Tier::Act, "critical") };
        let p = level(&[&exploited, &row("qs", Tier::Used, "low")], &[], 5);
        assert_eq!((p.level.as_str(), p.why.as_str()), ("severe", "next: exploited in attacks, used directly"));
        assert_eq!((p.act, p.critical, p.low, p.at), (1, 1, 1, 5));

        let p = level(&[&row("next", Tier::Act, "high"), &row("ws", Tier::Act, "high")], &[], 0);
        assert_eq!((p.level.as_str(), p.why.as_str()), ("elevated", "2 packages need action"));
        assert_eq!(level(&[&row("ws", Tier::Used, "high")], &[], 0).why, "ws: high vulnerability");
        let p = level(&[&row("ws", Tier::Used, "unknown")], &[], 0);
        assert_eq!((p.level.as_str(), p.why.as_str(), p.low), ("guarded", "1 lower-risk finding open", 1));
        assert_eq!(level(&[&row("ws", Tier::Dismissed, "critical")], &[], 0).level, "clear");
    }

    #[test]
    fn risks_raise_the_level_unless_set_aside() {
        assert_eq!(level(&[], &[&risk("high", None)], 0).why, "AWS key in .env");
        assert_eq!(level(&[], &[&risk("moderate", None)], 0).why, "1 other risk to look at");
        assert_eq!(level(&[], &[&risk("high", Some("test key"))], 0).level, "clear");
    }

    #[test]
    fn keeps_a_point_only_when_something_changed_and_forgets_removed_projects() {
        let mut s = State::default();
        s.folders.push(Folder { id: "f".into(), last_scan: 1, ..Default::default() });
        s.levels.insert("gone".into(), vec![LevelPoint::default()]);
        let act = vec![row("next", Tier::Act, "high")];
        record(&mut s, &act, &[], 100);
        record(&mut s, &act, &[], 200);
        record(&mut s, &[], &[], 300);
        let points = &list(&s)[0].points;
        assert_eq!(points.iter().map(|p| (p.at, p.level.as_str())).collect::<Vec<_>>(), [(100, "elevated"), (300, "clear")]);
        assert!(!s.levels.contains_key("gone"));
    }

    #[test]
    fn waits_until_a_project_was_checked_and_drops_old_points() {
        let mut s = State::default();
        s.folders.push(Folder { id: "f".into(), ..Default::default() });
        record(&mut s, &[], &[], 100);
        assert!(list(&s)[0].points.is_empty());
        s.folders[0].last_scan = 1;
        s.levels.insert("f".into(), vec![LevelPoint { at: 0, level: "guarded".into(), ..Default::default() }]);
        record(&mut s, &[], &[], KEEP_DAYS * 86_400 + 10);
        assert_eq!(list(&s)[0].points.len(), 1);
    }
}
