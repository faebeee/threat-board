//! Keeps the stored advisories and news within bounds as new ones arrive.
use super::feeds::KEEP_DAYS;
use crate::shared::http::Res;
use crate::shared::model::*;
use std::collections::{HashMap, HashSet};

/// Advisories kept, half of them at most malware reports.
const MAX_ADVISORIES: usize = 600;
/// News items kept.
const MAX_NEWS: usize = 2000;

/// Merges freshly loaded GitHub advisories into the stored ones, adds products CISA saw exploited in the last 60
/// days that no advisory covers, and keeps the newest within bounds. `today` is a `%Y-%m-%d` date.
pub fn merge_advisories(s: &mut State, fresh: Vec<Advisory>, today: chrono::NaiveDate) {
    // Exploited products outside the package ecosystems, such as browsers and firewalls.
    let since = (today - chrono::Duration::days(60)).format("%Y-%m-%d").to_string();
    let exploited: Vec<Advisory> = s
        .kev
        .iter()
        .filter(|(_, k)| k.added >= since)
        .map(|(cve, k)| Advisory {
            id: cve.clone(),
            cve: Some(cve.clone()),
            summary: k.name.clone(),
            description: k.description.clone(),
            severity: "unknown".into(),
            kind: "exploited".into(),
            published: k.added.clone(),
            url: format!("https://nvd.nist.gov/vuln/detail/{cve}"),
            packages: vec![],
        })
        .collect();
    let mut all: HashMap<String, Advisory> = s.advisories.drain(..).filter(|a| a.kind != "exploited").map(|a| (a.id.clone(), a)).collect();
    all.extend(fresh.into_iter().map(|a| (a.id.clone(), a)));
    let covered: HashSet<String> = all.values().filter_map(|a| a.cve.clone()).collect();
    let mut list: Vec<Advisory> = all.into_values().collect();
    list.sort_by(|a, b| b.published.cmp(&a.published));
    // Malware entries arrive in bulk; cap them separately so they do not push out everything else.
    let (mut malware, mut rest) = (0, 0);
    list.retain(|a| {
        let n = if a.kind == "malware" { &mut malware } else { &mut rest };
        *n += 1;
        *n <= MAX_ADVISORIES / 2
    });
    list.extend(exploited.into_iter().filter(|a| !covered.contains(&a.id)));
    list.sort_by(|a, b| b.published.cmp(&a.published));
    s.advisories = list;
}

/// Adds news items, newest first, keeping `KEEP_DAYS` of them and at most `MAX_NEWS`. An item seen before keeps
/// its earliest date, as entries without one get the time they first appeared.
pub fn merge_news(s: &mut State, items: Vec<NewsItem>, at_now: i64) {
    let oldest = at_now - KEEP_DAYS * 86_400;
    let mut by_id: HashMap<String, NewsItem> = s.news.drain(..).map(|n| (n.id.clone(), n)).collect();
    for mut i in items {
        if let Some(known) = by_id.get(&i.id) {
            i.published = i.published.min(known.published);
        }
        by_id.insert(i.id.clone(), i);
    }
    let mut list: Vec<NewsItem> = by_id.into_values().filter(|n| n.published >= oldest).collect();
    list.sort_by(|a, b| b.published.cmp(&a.published).then_with(|| a.id.cmp(&b.id)));
    list.truncate(MAX_NEWS);
    s.news = list;
}

/// What reading one source gave: its id, and its items with the newest X post id, or why it failed.
pub type Fetched = (String, Res<(Vec<NewsItem>, Option<String>)>);

/// Whether X searches are read in this check: always when the user asked, otherwise once their interval passed.
pub fn x_due(s: &State, at: i64, manual: bool) -> bool {
    manual || at - s.last_x_check >= s.settings.x_interval_minutes.max(15) * 60
}

/// Stores what the sources gave and how each fared, then groups reports of the same event. Returns how many
/// sources failed.
pub fn apply_fetched(s: &mut State, results: Vec<Fetched>, at: i64) -> usize {
    let mut failed = 0;
    for (id, result) in results {
        let Some(source) = s.sources.iter_mut().find(|x| x.id == id) else {
            continue;
        };
        match result {
            Ok((items, newest)) => {
                source.error = None;
                source.last_fetch = at;
                source.since_id = newest.or(source.since_id.take());
                merge_news(s, items, at);
            }
            Err(e) => {
                source.error = Some(e);
                failed += 1;
            }
        }
    }
    super::group::assign(&mut s.news);
    failed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_exploited_products_no_advisory_covers() {
        let mut s = State::default();
        let kev = |added: &str| Kev { added: added.into(), name: "Browser".into(), ..Default::default() };
        s.kev.insert("CVE-1".into(), kev("2026-12-10"));
        s.kev.insert("CVE-2".into(), kev("2026-12-11"));
        s.kev.insert("CVE-3".into(), kev("2026-01-01"));
        s.advisories.push(Advisory { id: "OLD".into(), published: "2026-11-01".into(), ..Default::default() });
        let fresh = vec![Advisory { id: "GHSA-1".into(), cve: Some("CVE-2".into()), published: "2026-12-12".into(), ..Default::default() }];
        merge_advisories(&mut s, fresh, chrono::NaiveDate::from_ymd_opt(2026, 12, 18).unwrap());
        let ids: Vec<_> = s.advisories.iter().map(|a| (a.id.as_str(), a.kind.as_str())).collect();
        assert_eq!(ids, [("GHSA-1", ""), ("CVE-1", "exploited"), ("OLD", "")]);
    }

    #[test]
    fn caps_malware_reports_on_their_own() {
        let mut s = State::default();
        let fresh = (0..MAX_ADVISORIES)
            .map(|i| Advisory { id: format!("MAL-{i}"), kind: "malware".into(), ..Default::default() })
            .chain([Advisory { id: "GHSA-1".into(), ..Default::default() }]);
        merge_advisories(&mut s, fresh.collect(), chrono::NaiveDate::from_ymd_opt(2026, 12, 18).unwrap());
        assert_eq!(s.advisories.len(), MAX_ADVISORIES / 2 + 1);
        assert!(s.advisories.iter().any(|a| a.id == "GHSA-1"));
    }

    #[test]
    fn keeps_the_first_date_and_drops_old_news() {
        let day = 86_400;
        let at = 100 * day;
        let item = |id: &str, published: i64| NewsItem { id: id.into(), published, ..Default::default() };
        let mut s = State::default();
        merge_news(&mut s, vec![item("a", at - day), item("old", at - 50 * day)], at);
        merge_news(&mut s, vec![item("a", at), item("b", at - 2 * day)], at);
        let got: Vec<_> = s.news.iter().map(|n| (n.id.as_str(), n.published)).collect();
        assert_eq!(got, [("a", at - day), ("b", at - 2 * day)]);
    }

    #[test]
    fn records_how_each_source_fared() {
        let at = 100 * 86_400;
        let sources = vec![Source { id: "a".into(), since_id: Some("1".into()), ..Default::default() }, Source { id: "b".into(), ..Default::default() }];
        let mut s = State { sources, ..Default::default() };
        let item = NewsItem { id: "n".into(), title: "x".into(), published: at, ..Default::default() };
        let failed =
            apply_fetched(&mut s, vec![("a".into(), Ok((vec![item], None))), ("b".into(), Err("timed out".into())), ("gone".into(), Err("x".into()))], at);
        assert_eq!(failed, 1);
        assert_eq!((s.sources[0].last_fetch, s.sources[0].since_id.as_deref()), (at, Some("1")));
        assert_eq!(s.sources[1].error.as_deref(), Some("timed out"));
        assert_eq!(s.news.len(), 1);
        assert!(x_due(&s, at, true) && x_due(&s, at, false));
        s.last_x_check = at - 60;
        assert!(!x_due(&s, at, false));
    }
}
