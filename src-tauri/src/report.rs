//! The weekly report (README "Weekly report"): the last seven days across all projects as Markdown, for people who
//! do not run the app. Written only to the file the user chooses.
use crate::board::{self, Tier};
use crate::levels::LevelPoint;
use crate::model::*;
use crate::threats;
use chrono::{Local, TimeZone};

const WEEK: i64 = 7 * 86_400;
/// At most this many lines in a list, so the report stays short.
const MAX_LINES: usize = 15;
const LEVELS: [&str; 4] = ["clear", "guarded", "elevated", "severe"];

/// The report of the seven days up to `at`.
pub fn weekly(s: &State, at: i64) -> String {
    let from = at - WEEK;
    let name = |id: &str| s.folders.iter().find(|f| f.id == id).map_or_else(|| if id == MACHINE { "This computer".into() } else { id.to_string() }, |f| f.name.clone());
    let mut out = vec![format!("# Security report, {} to {}", date(from), date(at)), String::new()];
    out.push(format!("Written by Situation Board on this computer on {}. Covers {}.", date(at), plural(s.folders.len(), "project", "projects")));

    // Each project now and a week ago, from the recorded threat levels.
    let rows: Vec<(String, Option<&LevelPoint>, Option<&LevelPoint>)> = s
        .folders
        .iter()
        .map(|f| {
            let points = s.levels.get(&f.id).map(Vec::as_slice).unwrap_or_default();
            (f.name.clone(), points.last(), points.iter().rev().find(|p| p.at <= from))
        })
        .collect();
    let open = |p: Option<&LevelPoint>| p.map(|p| p.critical + p.high + p.moderate + p.low);
    let now_open: u32 = rows.iter().filter_map(|r| open(r.1)).sum();
    let then_open: Option<u32> = rows.iter().all(|r| r.2.is_some()).then(|| rows.iter().filter_map(|r| open(r.2)).sum());
    let events: Vec<&crate::briefing::Event> = s.events.iter().filter(|e| e.at > from && e.at <= at).collect();
    let count = |kind: &str| events.iter().filter(|e| e.kind == kind).count();
    let fixes: Vec<&FixRun> = s.fixes.iter().filter(|f| f.started > from && f.started <= at && matches!(f.status.as_str(), "done" | "passed")).collect();

    out.extend([String::new(), "## Summary".into(), String::new()]);
    match (worst(rows.iter().filter_map(|r| r.1)), worst(rows.iter().filter_map(|r| r.2))) {
        (Some(now), Some(then)) if now != then => out.push(format!("- Threat level: **{}**, was {} a week ago", title(now), title(then))),
        (Some(now), Some(_)) => out.push(format!("- Threat level: **{}**, as a week ago", title(now))),
        (Some(now), None) => out.push(format!("- Threat level: **{}**", title(now))),
        (None, _) => out.push("- Threat level: not recorded yet".into()),
    }
    out.push(match then_open {
        Some(then) => format!("- Open vulnerable packages: **{now_open}** ({})", change(now_open, then)),
        None => format!("- Open vulnerable packages: **{now_open}**"),
    });
    out.push(format!("- New findings: {} · more urgent: {} · resolved: {}", count("new"), count("worse"), count("resolved")));
    out.push(format!("- Fixes applied on a branch: {}", fixes.len()));

    out.extend([String::new(), "## Projects".into(), String::new()]);
    out.push("| Project | Threat level | A week ago | Open | Change | To act on now |".into());
    out.push("| --- | --- | --- | --- | --- | --- |".into());
    for (project, now, then) in &rows {
        let level = |p: &Option<&LevelPoint>| p.map_or("not recorded".to_string(), |p| title(&p.level));
        let moved = match (open(*now), open(*then)) {
            (Some(a), Some(b)) => change(a, b),
            _ => "".into(),
        };
        out.push(format!(
            "| {} | {} | {} | {} | {moved} | {} |",
            cell(project),
            level(now),
            level(then),
            open(*now).map_or(String::new(), |n| n.to_string()),
            now.map_or(String::new(), |p| p.act.to_string())
        ));
    }

    let act: Vec<board::PackageRow> = board::packages(s).into_iter().filter(|r| r.tier == Tier::Act).collect();
    out.extend([String::new(), "## To act on now".into(), String::new()]);
    if act.is_empty() {
        out.push("Nothing needs action.".into());
    }
    for r in act.iter().take(MAX_LINES) {
        let version = r.installs.first().map_or("", |i| i.version.as_str());
        let fix = match (&r.fix, &r.upgrade) {
            (Some(_), Some(u)) => format!("update to {} ({} upgrade{})", u.to, u.kind, if u.breaking { ", may break" } else { "" }),
            (Some(f), None) => format!("update to {f}"),
            (None, _) if r.malware => "remove it".into(),
            (None, _) => "no fix published yet".into(),
        };
        out.push(format!("- **{} {version}** in {}: {}, {}. Fix: {fix}.", r.name, name(&r.folder_id), r.severity, lower_first(&r.reason)));
    }
    more(&mut out, act.len());

    for (heading, kind) in [("New this week", "new"), ("More urgent this week", "worse"), ("Resolved this week", "resolved")] {
        let list: Vec<&&crate::briefing::Event> = events.iter().filter(|e| e.kind == kind).collect();
        if list.is_empty() {
            continue;
        }
        out.extend([String::new(), format!("## {heading}"), String::new()]);
        for e in list.iter().rev().take(MAX_LINES) {
            out.push(format!("- {} in {}: {} ({})", e.item.title, name(&e.item.folder_id), e.item.detail, date(e.at)));
        }
        more(&mut out, list.len());
    }

    if !fixes.is_empty() {
        out.extend([String::new(), "## Fixes applied".into(), String::new()]);
        for f in &fixes {
            out.push(format!("- {} in {}, on branch `{}` ({})", f.title, name(&f.folder_id), f.branch, date(f.started)));
        }
    }

    let health: Vec<threats::Risk> = threats::risks(s)
        .into_iter()
        .filter(|r| r.dismissed.is_none() && matches!(r.kind, "lookalike" | "deprecated" | "unmaintained"))
        .collect();
    if !health.is_empty() {
        out.extend([String::new(), "## Package health".into(), String::new()]);
        for r in health.iter().take(MAX_LINES) {
            out.push(format!("- {} in {} ({})", r.title, name(&r.folder_id), r.severity));
        }
        more(&mut out, health.len());
    }
    out.push(String::new());
    out.join("\n")
}

/// Writes the report to the path the user chose.
pub fn write(s: &State, path: &str) -> Result<(), String> {
    std::fs::write(path, weekly(s, now())).map_err(|e| format!("Could not save the report: {e}"))
}

/// The most severe level among the points.
fn worst<'a>(points: impl Iterator<Item = &'a LevelPoint>) -> Option<&'a str> {
    points.map(|p| p.level.as_str()).max_by_key(|l| LEVELS.iter().position(|x| x == l))
}

fn more(out: &mut Vec<String>, total: usize) {
    if total > MAX_LINES {
        out.push(format!("- and {} more", total - MAX_LINES));
    }
}

fn date(at: i64) -> String {
    Local.timestamp_opt(at, 0).single().map_or_else(String::new, |d| d.format("%-d %b %Y").to_string())
}

fn title(level: &str) -> String {
    let mut c = level.chars();
    c.next().map_or_else(String::new, |f| f.to_uppercase().chain(c).collect())
}

fn change(now: u32, then: u32) -> String {
    match now.cmp(&then) {
        std::cmp::Ordering::Greater => format!("+{} since a week ago", now - then),
        std::cmp::Ordering::Less => format!("−{} since a week ago", then - now),
        std::cmp::Ordering::Equal => "no change".into(),
    }
}

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

fn lower_first(s: &str) -> String {
    let mut c = s.chars();
    c.next().map_or_else(String::new, |f| f.to_lowercase().chain(c).collect())
}

/// Table cells cannot hold a pipe or a line break.
fn cell(s: &str) -> String {
    s.replace('|', "\\|").replace('\n', " ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::briefing::Event;

    fn point(at: i64, level: &str, high: u32, act: u32) -> LevelPoint {
        LevelPoint { at, level: level.into(), high, act, ..Default::default() }
    }

    #[test]
    fn reports_the_week_across_projects() {
        let at = 100 * 86_400;
        let mut s = State::default();
        s.folders.push(Folder { id: "a".into(), name: "acme|web".into(), ..Default::default() });
        s.folders.push(Folder { id: "b".into(), name: "docs".into(), ..Default::default() });
        s.levels.insert("a".into(), vec![point(at - 10 * 86_400, "guarded", 1, 0), point(at - 2 * 86_400, "elevated", 3, 1)]);
        s.levels.insert("b".into(), vec![point(at - 20 * 86_400, "clear", 0, 0)]);
        let item = SeenItem { folder_id: "a".into(), title: "next 14.1.0".into(), detail: "critical".into(), rank: 0, path: String::new() };
        s.events.push(Event { at: at - 86_400, kind: "new".into(), key: "a|npm|next".into(), item: item.clone() });
        s.events.push(Event { at: at - 30 * 86_400, kind: "resolved".into(), key: "old".into(), item });
        s.fixes.push(FixRun { title: "Update next".into(), folder_id: "a".into(), branch: "situation-board/next".into(), status: "done".into(), started: at - 3600, ..Default::default() });

        let md = weekly(&s, at);
        assert!(md.starts_with("# Security report, "), "{md}");
        assert!(md.contains("- Threat level: **Elevated**, was Guarded a week ago"), "{md}");
        assert!(md.contains("- Open vulnerable packages: **3** (+2 since a week ago)"), "{md}");
        assert!(md.contains("- New findings: 1 · more urgent: 0 · resolved: 0"), "{md}");
        assert!(md.contains("| acme\\|web | Elevated | Guarded | 3 | +2 since a week ago | 1 |"), "{md}");
        assert!(md.contains("| docs | Clear | Clear | 0 | no change | 0 |"), "{md}");
        assert!(md.contains("## New this week\n\n- next 14.1.0 in acme|web: critical"), "{md}");
        assert!(!md.contains("## Resolved this week"), "older events are left out");
        assert!(md.contains("- Update next in acme|web, on branch `situation-board/next`"), "{md}");
        assert!(md.contains("## To act on now\n\nNothing needs action."), "{md}");
    }

    #[test]
    fn says_when_nothing_was_recorded() {
        let mut s = State::default();
        s.folders.push(Folder { id: "a".into(), name: "a".into(), ..Default::default() });
        let md = weekly(&s, 100 * 86_400);
        assert!(md.contains("- Threat level: not recorded yet"));
        assert!(md.contains("- Open vulnerable packages: **0**\n"));
        assert!(md.contains("| a | not recorded | not recorded |  |  |  |"));
    }
}
