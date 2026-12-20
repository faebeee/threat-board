//! Daily briefings: what happened in the 24 hours up to a set time of day (06:00 unless changed).
//!
//! What happened is read from an event log that every check adds to (findings that appeared, got worse or were
//! resolved), from the lockfile history, from the fixes that were applied and from the news. The app words every
//! briefing itself, in sections, so a briefing exists without a model; a local model adds a headline and a short
//! narrative when one is available. Briefings are kept in their own file and can be browsed and searched.
use crate::features::packages::{PackageRow, Tier};
use crate::features::{changes, intel};
use crate::shared::findings::Risk;
use crate::shared::model::*;
use crate::shared::text::capitalize;
use chrono::{Duration as Days, Local, NaiveTime, TimeZone};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

/// Events older than this are dropped; briefings keep what they used.
const KEEP_EVENTS_DAYS: i64 = 90;
/// Briefings kept, newest first: almost three years of days.
const MAX_BRIEFINGS: usize = 1000;
/// Items per section, so a busy day stays readable.
const MAX_ITEMS: usize = 12;

/// What happened in one 24-hour period, as the briefings page shows it. Kept for browsing and search.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Briefing {
    /// The local date the period ends on, such as 2026-12-18.
    pub id: String,
    pub from: i64,
    pub to: i64,
    pub written: i64,
    /// From the model, or the app's own line when there is none.
    pub headline: String,
    /// The model's short narrative; empty without a model.
    pub points: Vec<SummaryPoint>,
    /// Which model wrote the narrative; empty when the app wrote everything.
    pub model: String,
    pub sections: Vec<Section>,
    pub counts: Counts,
}

/// One part of a briefing, such as the new findings or the news.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Section {
    /// new | resolved | open | dependencies | fixes | news
    pub kind: String,
    pub title: String,
    pub items: Vec<Item>,
    /// Items left out to keep the section short.
    pub more: usize,
}

/// One line of a section.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Item {
    pub text: String,
    pub detail: String,
    /// The project's name, empty for news.
    pub project: String,
    /// critical | high | moderate | low | note | good
    pub level: String,
    /// An address on the web, for news.
    pub url: String,
    /// What the board opens for it: `package:<key>`, `risk:<key>` or `news:<id>`; empty for nothing.
    pub link: String,
}

/// How many findings were new, resolved and open in the period, and how many news items named the projects.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Counts {
    pub new: usize,
    pub resolved: usize,
    pub open: usize,
    pub news: usize,
}

/// A briefing without its sections, for the list.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    pub id: String,
    pub from: i64,
    pub to: i64,
    pub written: i64,
    pub headline: String,
    pub model: String,
    pub counts: Counts,
}

impl Briefing {
    /// The briefing without its sections, for the list.
    pub fn meta(&self) -> Meta {
        Meta {
            id: self.id.clone(),
            from: self.from,
            to: self.to,
            written: self.written,
            headline: self.headline.clone(),
            model: self.model.clone(),
            counts: self.counts.clone(),
        }
    }

    /// Whether every word of the query appears somewhere in the briefing, ignoring case.
    pub fn matches(&self, query: &str) -> bool {
        let words: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
        if words.is_empty() {
            return true;
        }
        let mut text = format!("{} {}", self.headline, self.id);
        for p in &self.points {
            text.push(' ');
            text.push_str(&p.text);
        }
        for s in &self.sections {
            for i in &s.items {
                text.push_str(&format!(" {} {} {}", i.text, i.detail, i.project));
            }
        }
        let text = text.to_lowercase();
        words.iter().all(|w| text.contains(w))
    }
}

// ---------------------------------------------------------------- the period

/// The end of the most recent period: the last time the clock showed `minute` (minutes after midnight), at or
/// before `now`. Local time, so it follows daylight saving.
pub fn period_end(now: i64, minute: u32) -> i64 {
    let minute = minute.min(24 * 60 - 1);
    let at = NaiveTime::from_hms_opt(minute / 60, minute % 60, 0).unwrap_or_default();
    let today = Local.timestamp_opt(now, 0).single().map(|d| d.date_naive()).unwrap_or_default();
    let local = |day: chrono::NaiveDate| Local.from_local_datetime(&day.and_time(at)).earliest().map(|d| d.timestamp());
    match local(today) {
        Some(end) if end <= now => end,
        _ => local(today - Days::days(1)).unwrap_or(now),
    }
}

/// The start of the period that ends at `end`: the same time of day, one day earlier.
pub fn period_start(end: i64) -> i64 {
    let Some(d) = Local.timestamp_opt(end, 0).single() else {
        return end - 86_400;
    };
    Local.from_local_datetime(&(d.naive_local() - Days::days(1))).earliest().map_or(end - 86_400, |d| d.timestamp())
}

/// The local date a period ends on, which names its briefing.
pub fn day_id(end: i64) -> String {
    Local.timestamp_opt(end, 0).single().map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default()
}

// ---------------------------------------------------------------- the event log

/// Compares what is open now with what was open after the last check and logs the difference. Projects that were
/// only now checked for the first time (`quiet`) start without events, as their findings are not news.
pub fn record(s: &mut State, rows: &[PackageRow], risks: &[Risk], quiet: &HashSet<String>, at: i64) {
    let items = changes::items(rows, risks);
    let Some(before) = s.open.take() else {
        s.open = Some(items);
        return;
    };
    let dismissed = changes::dismissed(rows, risks);
    let mut events = vec![];
    for (key, item) in &items {
        if quiet.contains(&item.folder_id) {
            continue;
        }
        match before.get(key) {
            None => events.push(Event { at, kind: "new".into(), key: key.clone(), item: item.clone() }),
            Some(old) if item.rank < old.rank => events.push(Event { at, kind: "worse".into(), key: key.clone(), item: item.clone() }),
            _ => {}
        }
    }
    let mut open = items;
    let exists = |id: &str| id == MACHINE || s.folders.iter().any(|f| f.id == id);
    for (key, item) in before {
        if open.contains_key(&key) || dismissed.contains(key.as_str()) || !exists(&item.folder_id) {
            continue;
        }
        // A new release grows old by itself; that is no news.
        if changes::is_gone(s, &key, &item) {
            if !key.contains("|risk|release:") {
                events.push(Event { at, kind: "resolved".into(), key, item });
            }
        } else {
            // Can't be checked right now: keep it, so it can still be resolved later.
            open.insert(key, item);
        }
    }
    s.events.extend(events);
    s.events.retain(|e| e.at >= at - KEEP_EVENTS_DAYS * 86_400);
    s.open = Some(open);
}

// ---------------------------------------------------------------- building

/// A finding's level: its severity while it is open, or else what its rank says.
fn level(key: &str, rank: u8, rows: &[PackageRow]) -> String {
    if let Some(r) = rows.iter().find(|r| r.key == key) {
        return r.severity.clone();
    }
    let order = if key.contains("|risk|") { ["critical", "high", "moderate", "low", "note"] } else { ["critical", "high", "moderate", "low", "low"] };
    order.get(rank as usize).copied().unwrap_or("note").into()
}

/// The board's link for a finding.
fn link(key: &str) -> String {
    format!("{}:{key}", if key.contains("|risk|") { "risk" } else { "package" })
}

fn section(kind: &str, title: &str, mut items: Vec<Item>) -> Option<Section> {
    if items.is_empty() {
        return None;
    }
    let more = items.len().saturating_sub(MAX_ITEMS);
    items.truncate(MAX_ITEMS);
    Some(Section { kind: kind.into(), title: title.into(), items, more })
}

/// What the app says about a period, before any model words it. `mentions` maps news ids to the packages they name.
pub fn build(s: &State, rows: &[PackageRow], from: i64, to: i64, mentions: &HashMap<String, Vec<String>>) -> Briefing {
    let project = |id: &str| {
        if id == MACHINE { "This computer".to_string() } else { s.folders.iter().find(|f| f.id == id).map_or(String::new(), |f| f.name.clone()) }
    };
    let within = |at: i64| at >= from && at < to;
    let in_period: Vec<&Event> = s.events.iter().filter(|e| within(e.at)).collect();
    // One line per finding: the latest thing that happened to it.
    let mut last: BTreeMap<&str, &Event> = BTreeMap::new();
    for e in &in_period {
        last.insert(e.key.as_str(), e);
    }
    let event_item = |e: &Event| Item {
        text: e.item.title.clone(),
        detail: if e.kind == "worse" { format!("More urgent now. {}", e.item.detail) } else { e.item.detail.clone() },
        project: project(&e.item.folder_id),
        level: if e.kind == "resolved" { "good".into() } else { level(&e.key, e.item.rank, rows) },
        url: String::new(),
        link: if e.kind == "resolved" { String::new() } else { link(&e.key) },
    };
    let mut new: Vec<&Event> = last.values().copied().filter(|e| e.kind != "resolved").collect();
    new.sort_by_key(|e| (e.item.rank, e.item.title.clone()));
    let resolved: Vec<&Event> = last.values().copied().filter(|e| e.kind == "resolved").collect();

    let open: Vec<&PackageRow> = rows.iter().filter(|r| r.tier == Tier::Act).collect();
    let open_items = open
        .iter()
        .map(|r| Item {
            text: format!("{} {}", r.name, r.installs.first().map_or("", |i| &i.version)),
            detail: match &r.fix {
                Some(f) => format!("{}. Update to {f}", r.reason),
                None => r.reason.clone(),
            },
            project: project(&r.folder_id),
            level: r.severity.clone(),
            url: String::new(),
            link: link(&r.key),
        })
        .collect();

    let mut deps = vec![];
    for f in &s.folders {
        let Some(h) = s.history.get(&f.id) else {
            continue;
        };
        let mut changed: Vec<String> = vec![];
        for (key, spans) in &h.spans {
            let name = key.split_once('|').map_or(key.as_str(), |(_, n)| n);
            let added: Vec<&Span> = spans.iter().filter(|x| within(x.from)).collect();
            let removed: Vec<&Span> = spans.iter().filter(|x| x.until != 0 && within(x.until)).collect();
            match (removed.first(), added.first()) {
                (Some(old), Some(new)) if old.version != new.version => changed.push(format!("{name} {} → {}", old.version, new.version)),
                (None, Some(new)) => changed.push(format!("{name} {} added", new.version)),
                (Some(old), None) => changed.push(format!("{name} {} removed", old.version)),
                _ => {}
            }
        }
        if !changed.is_empty() {
            changed.sort();
            let n = changed.len();
            let shown: Vec<String> = changed.into_iter().take(6).collect();
            let rest = n - shown.len();
            deps.push(Item {
                text: format!("{n} {} changed", if n == 1 { "dependency" } else { "dependencies" }),
                detail: format!("{}{}", shown.join(", "), if rest > 0 { format!(", and {rest} more") } else { String::new() }),
                project: f.name.clone(),
                level: "note".into(),
                url: String::new(),
                link: String::new(),
            });
        }
    }

    let fixes = s
        .fixes
        .iter()
        .filter(|x| x.finished > 0 && within(x.finished))
        .map(|x| Item {
            text: x.title.clone(),
            detail: match x.status.as_str() {
                "passed" => format!("Applied on {} and the tests passed", x.branch),
                "done" => format!("Applied on {}", x.branch),
                "failed" => format!("Applied on {}, but the tests failed", x.branch),
                _ => format!("Could not be applied: {}", x.message),
            },
            project: project(&x.folder_id),
            level: if matches!(x.status.as_str(), "passed" | "done") { "good".into() } else { "moderate".into() },
            url: String::new(),
            link: String::new(),
        })
        .collect();

    // One entry per event, the ones about your code and the most reported first.
    let mut seen = HashSet::new();
    let mut news: Vec<(bool, usize, &NewsItem)> = s
        .news
        .iter()
        .filter(|n| within(n.published) && seen.insert(n.group.as_str()))
        .map(|n| (mentions.contains_key(&n.id), s.news.iter().filter(|m| m.group == n.group).count(), n))
        .collect();
    news.sort_by_key(|(mine, reports, n)| (!mine, usize::MAX - reports, -n.published));
    let news_count = news.len();
    let news_items = news
        .into_iter()
        .map(|(mine, reports, n)| Item {
            text: n.title.clone(),
            detail: [
                (reports > 1).then(|| format!("{reports} sources")),
                mentions.get(&n.id).filter(|_| mine).map(|m| format!("mentions {}, which you use", m.join(", "))),
                (!n.cves.is_empty()).then(|| n.cves.iter().take(3).cloned().collect::<Vec<_>>().join(", ")),
            ]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" · "),
            project: String::new(),
            level: if mine { "high".into() } else { "note".into() },
            url: n.url.clone(),
            link: format!("news:{}", n.id),
        })
        .collect();

    let counts = Counts { new: new.len(), resolved: resolved.len(), open: open.len(), news: news_count };
    let sections = [
        section("new", "New or more urgent", new.into_iter().map(event_item).collect()),
        section("resolved", "Resolved", resolved.into_iter().map(event_item).collect()),
        section("open", "Still needs action", open_items),
        section("dependencies", "Dependency changes", deps),
        section("fixes", "Fixes applied", fixes),
        section("news", "In the news", news_items),
    ]
    .into_iter()
    .flatten()
    .collect();
    Briefing { id: day_id(to), from, to, written: now(), headline: headline(&counts), points: vec![], model: String::new(), sections, counts }
}

/// The app's own headline: what happened, in numbers.
pub fn headline(c: &Counts) -> String {
    let n = |count: usize, one: &str, many: &str| format!("{count} {}", if count == 1 { one } else { many });
    let mut parts = vec![];
    if c.new > 0 {
        parts.push(n(c.new, "new finding", "new findings"));
    }
    if c.resolved > 0 {
        parts.push(format!("{} resolved", c.resolved));
    }
    if c.open > 0 {
        parts.push(format!("{} still {}", c.open, if c.open == 1 { "needs action" } else { "need action" }));
    }
    if c.news > 0 {
        parts.push(n(c.news, "news report", "news reports"));
    }
    if parts.is_empty() {
        return "A quiet day: nothing new about your projects.".into();
    }
    format!("{}.", capitalize(&parts.join(", ")))
}

/// What the model is asked to word: the most important lines of the briefing, at most a handful.
pub fn facts(b: &Briefing) -> Vec<crate::features::summary::Fact> {
    let mut out = vec![];
    for s in &b.sections {
        let label = match s.kind.as_str() {
            "new" => "NEW",
            "resolved" => "FIXED",
            "open" => "ACT NOW",
            "news" => "NEWS",
            _ => continue,
        };
        let take = if s.kind == "news" { 2 } else { 3 };
        for i in s.items.iter().take(take) {
            let place = if i.project.is_empty() { String::new() } else { format!(" in project {}", i.project) };
            let detail = if i.detail.is_empty() { String::new() } else { format!(": {}", i.detail) };
            let must = [i.text.split_whitespace().next().unwrap_or_default().to_string(), i.project.clone()].into_iter().filter(|m| !m.is_empty()).collect();
            out.push(crate::features::summary::fact(format!("{label}: {}{place}{detail}.", i.text.trim_end_matches('.')), i.link.clone(), must));
        }
    }
    out
}

// ---------------------------------------------------------------- storage

/// Reads the briefings file; a missing or broken file is an empty list.
pub fn load(file: &Path) -> Vec<Briefing> {
    std::fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// Writes the kept briefings through a temporary file, so that a crash never leaves half a file.
pub fn save(file: &Path, list: &[Briefing]) -> Result<(), String> {
    let json = serde_json::to_vec(list).map_err(|e| e.to_string())?;
    let tmp = file.with_extension("tmp");
    std::fs::write(&tmp, json).and_then(|_| std::fs::rename(&tmp, file)).map_err(|e| format!("The briefing could not be saved: {e}"))
}

/// Puts a briefing in the list, newest first, replacing the one for the same day.
pub fn keep(list: &mut Vec<Briefing>, b: Briefing) {
    list.retain(|x| x.id != b.id);
    let at = list.iter().position(|x| x.to < b.to).unwrap_or(list.len());
    list.insert(at, b);
    list.truncate(MAX_BRIEFINGS);
}

/// Whether the period that ended last has no briefing yet and the board was checked after it ended, so its news is in.
pub fn due(s: &State, list: &[Briefing], now: i64) -> Option<i64> {
    let end = period_end(now, s.settings.briefing_minute);
    let written = list.iter().any(|b| b.to == end);
    (!s.folders.is_empty() && !written && s.last_check >= end).then_some(end)
}

// ---------------------------------------------------------------- trends

/// How many vulnerable packages a project had open, day by day.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Trend {
    pub folder_id: String,
    /// One count per day, oldest first; the last is now.
    pub counts: Vec<u32>,
}

/// The open vulnerable packages of every project over the last `days` days, worked back from what is open now
/// through the event log: a package that appeared since a day was not open then, and one resolved since was. Before
/// the log begins, a project keeps the count it had then. Other risks and dismissals are not counted.
pub fn trends(s: &State, now: i64, days: usize) -> Vec<Trend> {
    let package = |key: &str| !key.contains("|risk|");
    let open = s.open.as_ref();
    s.folders
        .iter()
        .map(|f| {
            let current = open.map_or(0, |o| o.iter().filter(|(k, i)| i.folder_id == f.id && package(k)).count() as i64);
            let counts = (0..days)
                .map(|d| {
                    let at = now - (days - 1 - d) as i64 * 86_400;
                    let mut n = current;
                    for e in s.events.iter().filter(|e| e.at > at && e.item.folder_id == f.id && package(&e.key)) {
                        match e.kind.as_str() {
                            "new" => n -= 1,
                            "resolved" => n += 1,
                            _ => {}
                        }
                    }
                    n.max(0) as u32
                })
                .collect();
            Trend { folder_id: f.id.clone(), counts }
        })
        .collect()
}

/// The briefing for the 24 hours from `from` to `to`, as the app words it, with the news of those hours that
/// names something the projects use.
pub fn for_period(s: &State, from: i64, to: i64) -> Briefing {
    let rows = crate::features::packages::packages(s);
    let index = intel::index(s, &rows);
    let period = s.news.iter().filter(|n| n.published >= from && n.published < to);
    let named = period.map(|n| (n.id.clone(), intel::mentions(n, &index).into_iter().map(|m| m.label).collect::<Vec<_>>()));
    let named = named.filter(|(_, m)| !m.is_empty()).collect();
    build(s, &rows, from, to, &named)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Timelike;

    fn local(y: i32, m: u32, d: u32, h: u32, min: u32) -> i64 {
        Local.with_ymd_and_hms(y, m, d, h, min, 0).earliest().unwrap().timestamp()
    }

    #[test]
    fn periods_end_at_the_set_time_of_day() {
        let end = period_end(local(2026, 12, 18, 9, 30), 6 * 60);
        assert_eq!(end, local(2026, 12, 18, 6, 0));
        assert_eq!(period_start(end), local(2026, 12, 17, 6, 0));
        assert_eq!(day_id(end), "2026-12-18");
        // Before 06:00 the last complete period ended yesterday.
        assert_eq!(period_end(local(2026, 12, 18, 5, 59), 6 * 60), local(2026, 12, 17, 6, 0));
        assert_eq!(period_end(local(2026, 12, 18, 6, 0), 6 * 60), local(2026, 12, 18, 6, 0));
        let late = Local.timestamp_opt(period_end(local(2026, 12, 18, 23, 59), 23 * 60 + 45), 0).unwrap();
        assert_eq!((late.hour(), late.minute()), (23, 45));
    }

    fn item(folder: &str, title: &str, rank: u8) -> SeenItem {
        SeenItem { folder_id: folder.into(), title: title.into(), detail: "d".into(), rank, path: "l".into() }
    }

    fn row(key: &str, tier: Tier) -> PackageRow {
        let (folder, rest) = key.split_once('|').unwrap();
        let name = rest.split('|').nth(1).unwrap_or_default();
        PackageRow {
            key: key.into(),
            folder_id: folder.into(),
            ecosystem: "npm".into(),
            name: name.into(),
            tier,
            reason: String::new(),
            severity: "high".into(),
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

    #[test]
    fn logs_what_appeared_got_worse_and_was_resolved() {
        let mut s = State { folders: vec![Folder { id: "f".into(), name: "shop".into(), baselined: true, ..Default::default() }], ..Default::default() };
        let quiet = HashSet::new();
        record(&mut s, &[row("f|npm|a", Tier::Used), row("f|npm|b", Tier::Used)], &[], &quiet, 10);
        assert!(s.events.is_empty(), "the first record is the baseline");

        record(&mut s, &[row("f|npm|a", Tier::Act), row("f|npm|c", Tier::Used)], &[], &quiet, 20);
        let got: Vec<(&str, &str)> = s.events.iter().map(|e| (e.kind.as_str(), e.key.as_str())).collect();
        assert_eq!(got, [("worse", "f|npm|a"), ("new", "f|npm|c"), ("resolved", "f|npm|b")]);

        // A project checked for the first time brings no news.
        s.folders.push(Folder { id: "g".into(), ..Default::default() });
        record(&mut s, &[row("f|npm|a", Tier::Act), row("f|npm|c", Tier::Used), row("g|npm|z", Tier::Act)], &[], &["g".to_string()].into(), 30);
        assert_eq!(s.events.len(), 3);
        assert!(s.open.as_ref().unwrap().contains_key("g|npm|z"));
    }

    #[test]
    fn builds_sections_for_the_period_only() {
        let mut s = State { folders: vec![Folder { id: "f".into(), name: "shop".into(), ..Default::default() }], ..Default::default() };
        let ev = |at, kind: &str, key: &str, rank| Event { at, kind: kind.into(), key: key.into(), item: item("f", key, rank) };
        s.events = vec![
            ev(50, "new", "f|npm|old", 0),
            ev(150, "new", "f|npm|a", 1),
            ev(160, "new", "f|npm|b", 0),
            ev(170, "resolved", "f|npm|old", 0),
            ev(250, "new", "f|npm|late", 0),
        ];
        let span = |v: &str, from, until| Span { version: v.into(), lockfile: "l".into(), from, until, script: false };
        s.history.insert("f".into(), History { spans: [("npm|lodash".to_string(), vec![span("1", 10, 120), span("2", 120, 0)])].into(), ..Default::default() });
        s.fixes.push(FixRun {
            title: "Update qs".into(),
            folder_id: "f".into(),
            branch: "fix/qs".into(),
            status: "passed".into(),
            finished: 130,
            ..Default::default()
        });
        let news = |id: &str, group: &str, at| NewsItem {
            id: id.into(),
            title: format!("Story {id}"),
            group: group.into(),
            published: at,
            url: format!("https://x/{id}"),
            ..Default::default()
        };
        s.news = vec![news("n1", "g1", 110), news("n2", "g1", 120), news("n3", "g2", 140), news("n4", "g3", 300)];
        let mentions = [("n3".to_string(), vec!["lodash".to_string()])].into();
        let b = build(&s, &[row("f|npm|a", Tier::Act)], 100, 200, &mentions);

        let titles: Vec<(&str, Vec<&str>)> = b.sections.iter().map(|x| (x.kind.as_str(), x.items.iter().map(|i| i.text.as_str()).collect())).collect();
        assert_eq!(
            titles,
            [
                ("new", vec!["f|npm|b", "f|npm|a"]),
                ("resolved", vec!["f|npm|old"]),
                ("open", vec!["a "]),
                ("dependencies", vec!["1 dependency changed"]),
                ("fixes", vec!["Update qs"]),
                ("news", vec!["Story n3", "Story n1"]),
            ]
        );
        assert_eq!(b.sections[3].items[0].detail, "lodash 1 → 2");
        assert_eq!(b.sections[5].items[0].detail, "mentions lodash, which you use");
        assert_eq!(b.sections[5].items[1].detail, "2 sources");
        assert_eq!(b.counts, Counts { new: 2, resolved: 1, open: 1, news: 2 });
        assert_eq!(b.headline, "2 new findings, 1 resolved, 1 still needs action, 2 news reports.");
        assert!(b.matches("LODASH story") && !b.matches("lodash nothing"));
        assert!(!facts(&b).is_empty());
    }

    #[test]
    fn keeps_one_briefing_a_day_newest_first() {
        let b = |id: &str, to| Briefing { id: id.into(), to, ..Default::default() };
        let mut list = vec![];
        keep(&mut list, b("2026-12-16", 16));
        keep(&mut list, b("2026-12-18", 18));
        keep(&mut list, b("2026-12-17", 17));
        keep(&mut list, Briefing { headline: "again".into(), ..b("2026-12-18", 18) });
        let ids: Vec<&str> = list.iter().map(|x| x.id.as_str()).collect();
        assert_eq!(ids, ["2026-12-18", "2026-12-17", "2026-12-16"]);
        assert_eq!(list[0].headline, "again");

        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("briefings.json");
        assert!(load(&file).is_empty());
        save(&file, &list).unwrap();
        assert_eq!(load(&file), list);
    }

    #[test]
    fn is_due_once_the_period_ended_and_the_board_was_checked() {
        let now = local(2026, 12, 18, 9, 0);
        let end = local(2026, 12, 18, 6, 0);
        let mut s = State { folders: vec![Folder::default()], last_check: end - 60, ..Default::default() };
        s.settings.briefing_minute = 360;
        assert_eq!(due(&s, &[], now), None, "not checked since 06:00");
        s.last_check = end + 60;
        assert_eq!(due(&s, &[], now), Some(end));
        assert_eq!(due(&s, &[Briefing { to: end, ..Default::default() }], now), None);
    }

    #[test]
    fn says_when_a_day_was_quiet() {
        assert_eq!(headline(&Counts::default()), "A quiet day: nothing new about your projects.");
        assert_eq!(headline(&Counts { resolved: 2, ..Default::default() }), "2 resolved.");
    }

    #[test]
    fn trends_work_back_from_what_is_open() {
        let day = 86_400;
        let now = 10 * day;
        let mut s =
            State { folders: vec![Folder { id: "f".into(), ..Default::default() }, Folder { id: "g".into(), ..Default::default() }], ..Default::default() };
        s.open = Some(
            [("f|npm|a", "f"), ("f|npm|b", "f"), ("f|risk|secret:x", "f"), ("g|npm|c", "g")].iter().map(|(k, f)| (k.to_string(), item(f, k, 1))).collect(),
        );
        let ev = |at, kind: &str, key: &str| Event { at, kind: kind.into(), key: key.into(), item: item(&key[..1], key, 1) };
        s.events = vec![
            ev(now - day / 2, "new", "f|npm|b"),
            ev(now - 2 * day - 10, "resolved", "f|npm|old"),
            ev(now - day / 2, "new", "f|risk|secret:x"),
            ev(now - day / 2, "worse", "f|npm|a"),
        ];
        let t = trends(&s, now, 4);
        assert_eq!(t[0], Trend { folder_id: "f".into(), counts: vec![2, 1, 1, 2] });
        assert_eq!(t[1].counts, vec![1, 1, 1, 1]);
    }

    #[test]
    fn writes_a_period_with_the_news_that_names_a_package() {
        let mut s = State::default();
        let p = Installed { ecosystem: "npm".into(), name: "event-stream".into(), version: "1".into(), ..Default::default() };
        s.folders.push(Folder { id: "f".into(), scan: Scan { packages: vec![p], ..Default::default() }, ..Default::default() });
        let item = |id: &str, title: &str, published| NewsItem { id: id.into(), title: title.into(), published, ..Default::default() };
        s.news = vec![item("in", "event-stream compromised", 150), item("other", "Weather", 150), item("late", "event-stream again", 300)];
        let b = for_period(&s, 100, 200);
        assert_eq!((b.from, b.to), (100, 200));
        let text = serde_json::to_string(&b).unwrap();
        assert!(text.contains("event-stream compromised") && !text.contains("again"));
    }
}
