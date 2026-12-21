//! How long vulnerable packages stay open (README "Security posture"): their age against a target per tier, how
//! long exploited ones have been installed since CISA listed them, the chance that one of them is exploited, and
//! how long fixes took.
use crate::features::packages::{PackageRow, Tier};
use crate::shared::model::*;
use serde::Serialize;

const DAY: i64 = 86_400;
/// The fixes the time to fix covers.
const FIXED_DAYS: i64 = 90;

/// How many days a finding of each tier may stay open: Act now a week, a package you use a month, one that only
/// another package needs a quarter. Development-only findings have no target.
pub const TARGETS: [(Tier, i64); 3] = [(Tier::Act, 7), (Tier::Used, 30), (Tier::Indirect, 90)];

/// How long the open findings of a set of projects have been open, and how fast they got fixed.
#[derive(Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Exposure {
    /// Open findings per tier that has a target.
    pub tiers: Vec<TierAge>,
    /// Open findings that CISA lists as exploited, longest exposed first.
    pub exploited: Vec<Exploited>,
    /// The chance, from 0 to 1, that at least one open finding is exploited in the next 30 days, from EPSS.
    pub chance: f32,
    /// How many open findings EPSS expects to be exploited in the next 30 days: the sum of their scores.
    pub expected: f32,
    /// Open findings that have an EPSS score.
    pub scored: usize,
    /// The open finding with the highest EPSS score: (name, score).
    pub top: Option<(String, f32)>,
    /// Fixes of the last 90 days per tier.
    pub fixed: Vec<TierFix>,
    /// When the app began to keep ages; a finding open before then counts from this time.
    pub since: i64,
}

/// The open findings of one tier against its target.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TierAge {
    pub tier: Tier,
    pub target_days: i64,
    pub open: usize,
    /// Open for longer than the target.
    pub overdue: usize,
    /// When the oldest one was first seen, 0 with none open.
    pub oldest: i64,
    /// Its name, as the board shows it.
    pub oldest_name: String,
}

/// An exploited vulnerable package, and since when it has been installed while listed.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Exploited {
    pub key: String,
    pub folder_id: String,
    pub name: String,
    /// The later of when CISA listed it and when the app first saw it open.
    pub since: i64,
}

/// How fast the findings of one tier got fixed.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TierFix {
    pub tier: Tier,
    pub fixed: usize,
    /// Median days from first seen to fixed.
    pub median_days: f32,
    /// Fixed within the target.
    pub on_time: usize,
}

fn date(s: &str) -> Option<i64> {
    chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()?.and_hms_opt(0, 0, 0).map(|d| d.and_utc().timestamp())
}

/// The exposure of the projects in `folders`, at `now`.
pub fn exposure(s: &State, rows: &[PackageRow], folders: &[&str], now: i64) -> Exposure {
    let open: Vec<&PackageRow> = rows.iter().filter(|r| r.tier != Tier::Dismissed && folders.contains(&r.folder_id.as_str())).collect();
    let first_seen = |r: &PackageRow| s.opened.get(&r.key).map_or(now, |o| o.at);
    let label = |r: &PackageRow| format!("{} {}", r.name, r.installs.first().map_or("", |i| &i.version)).trim().to_string();

    let tiers = TARGETS
        .iter()
        .map(|(tier, days)| {
            let mine: Vec<&&PackageRow> = open.iter().filter(|r| r.tier == *tier).collect();
            let oldest = mine.iter().min_by_key(|r| first_seen(r));
            TierAge {
                tier: *tier,
                target_days: *days,
                open: mine.len(),
                overdue: mine.iter().filter(|r| now - first_seen(r) > days * DAY).count(),
                oldest: oldest.map_or(0, |r| first_seen(r)),
                oldest_name: oldest.map(|r| label(r)).unwrap_or_default(),
            }
        })
        .collect();

    let mut exploited: Vec<Exploited> = open
        .iter()
        .filter(|r| r.exploited)
        .map(|r| {
            let listed = r.advisories.iter().filter(|a| a.dismissed.is_none()).filter_map(|a| date(&a.kev.as_ref()?.added)).min().unwrap_or(0);
            Exploited { key: r.key.clone(), folder_id: r.folder_id.clone(), name: label(r), since: listed.max(first_seen(r)) }
        })
        .collect();
    exploited.sort_by_key(|e| e.since);

    let scores: Vec<(&&PackageRow, f32)> = open.iter().filter_map(|r| Some((r, r.epss?.clamp(0.0, 1.0)))).collect();
    let chance = 1.0 - scores.iter().fold(1.0, |left, (_, p)| left * (1.0 - p));
    let top = scores.iter().max_by(|a, b| a.1.total_cmp(&b.1)).map(|(r, p)| (label(r), *p));

    let fixed = TARGETS
        .iter()
        .filter_map(|(tier, days)| {
            let mut took: Vec<i64> = s
                .closed
                .iter()
                .filter(|c| c.tier == *tier as u8 && c.closed >= now - FIXED_DAYS * DAY && folders.contains(&c.folder_id.as_str()))
                .map(|c| c.closed - c.opened)
                .collect();
            if took.is_empty() {
                return None;
            }
            took.sort_unstable();
            let mid = took.len() / 2;
            let median = if took.len().is_multiple_of(2) { (took[mid - 1] + took[mid]) as f32 / 2.0 } else { took[mid] as f32 };
            Some(TierFix { tier: *tier, fixed: took.len(), median_days: median / DAY as f32, on_time: took.iter().filter(|t| **t <= days * DAY).count() })
        })
        .collect();

    Exposure {
        tiers,
        exploited,
        chance: if scores.is_empty() { 0.0 } else { chance },
        expected: scores.iter().map(|(_, p)| p).sum(),
        scored: scores.len(),
        top,
        fixed,
        since: s.tracked_since,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::packages::Finding;
    use crate::features::posture::track::tests::row;

    fn finding(kev: Option<&str>) -> Finding {
        Finding {
            id: "GHSA-1".into(),
            cve: None,
            summary: String::new(),
            severity: "critical".into(),
            score: None,
            epss: None,
            kev: kev.map(|added| Kev { added: added.into(), ..Default::default() }),
            malware: false,
            informational: false,
            fix: None,
            published: String::new(),
            tier: Tier::Act,
            dismissed: None,
            status: None,
            review: None,
            reopened: None,
            reach: None,
        }
    }

    #[test]
    fn ages_findings_against_their_target() {
        let now = 100 * DAY;
        let mut s = State { tracked_since: 10 * DAY, ..Default::default() };
        let mut opened = |key: &str, days_ago: i64| {
            s.opened.insert(key.into(), Opened { at: now - days_ago * DAY, folder_id: "f".into(), ..Default::default() });
        };
        opened("f|npm|old", 20);
        opened("f|npm|new", 2);
        opened("f|npm|lib", 40);
        let rows = [row("f|npm|old", Tier::Act), row("f|npm|new", Tier::Act), row("f|npm|lib", Tier::Used), row("g|npm|x", Tier::Act)];
        let e = exposure(&s, &rows, &["f"], now);
        assert_eq!(e.tiers[0], TierAge { tier: Tier::Act, target_days: 7, open: 2, overdue: 1, oldest: now - 20 * DAY, oldest_name: "old 1.0.0".into() });
        assert_eq!((e.tiers[1].open, e.tiers[1].overdue), (1, 1));
        assert_eq!((e.tiers[2].open, e.tiers[2].oldest), (0, 0));
        assert_eq!(e.since, 10 * DAY);
        // Not seen open by a check yet: counts from now.
        assert_eq!(exposure(&s, &rows, &["g"], now).tiers[0].overdue, 0);
    }

    #[test]
    fn dates_exploited_findings_from_their_listing() {
        let now = date("2026-12-21").unwrap();
        let mut r = row("f|npm|a", Tier::Act);
        r.exploited = true;
        r.advisories = vec![finding(Some("2026-11-01")), finding(Some("2026-12-01"))];
        let mut s = State::default();
        s.opened.insert(r.key.clone(), Opened { at: date("2026-10-01").unwrap(), folder_id: "f".into(), ..Default::default() });
        let e = exposure(&s, &[r], &["f"], now);
        assert_eq!(e.exploited[0].since, date("2026-11-01").unwrap(), "installed before the listing: counts from the listing");
    }

    #[test]
    fn works_out_the_chance_of_exploitation() {
        let mut a = row("f|npm|a", Tier::Used);
        a.epss = Some(0.5);
        let mut b = row("f|npm|b", Tier::Indirect);
        b.epss = Some(0.2);
        let e = exposure(&State::default(), &[a, b, row("f|npm|c", Tier::Dev)], &["f"], 0);
        assert!((e.chance - 0.6).abs() < 1e-6 && (e.expected - 0.7).abs() < 1e-6);
        assert_eq!((e.scored, e.top.unwrap().0.as_str()), (2, "a 1.0.0"));
        assert_eq!(exposure(&State::default(), &[], &["f"], 0).chance, 0.0);
    }

    #[test]
    fn times_the_fixes_of_the_last_90_days() {
        let now = 200 * DAY;
        let fix = |tier: u8, days: i64, ago: i64| Closed {
            key: "k".into(),
            folder_id: "f".into(),
            tier,
            opened: now - ago * DAY - days * DAY,
            closed: now - ago * DAY,
        };
        let s = State { closed: vec![fix(0, 2, 1), fix(0, 10, 5), fix(0, 4, 3), fix(1, 50, 2), fix(0, 1, 120)], ..Default::default() };
        let e = exposure(&s, &[], &["f"], now);
        assert_eq!(e.fixed[0], TierFix { tier: Tier::Act, fixed: 3, median_days: 4.0, on_time: 2 });
        assert_eq!((e.fixed[1].tier, e.fixed[1].on_time), (Tier::Used, 0));
        assert_eq!(e.fixed.len(), 2);
    }
}
