//! Finds news items that report the same event, so the UI can show them as one.
use crate::shared::model::NewsItem;
use std::collections::{HashMap, HashSet};

/// Reports of one event appear within this time.
const WINDOW: i64 = 5 * 86_400;
/// Round-ups name many CVEs without being about any of them.
pub const MAX_CVES: usize = 3;
const SIMILAR: f32 = 0.42;

/// Words that say little about which event a headline is about.
const STOP: &[&str] = &[
    "the", "and", "for", "with", "from", "that", "this", "are", "was", "were", "has", "have", "had", "its", "into", "over", "via", "how", "why", "what", "you",
    "your", "not", "can", "could", "may", "will", "after", "before", "about", "than", "more", "new", "now", "out", "all", "our", "their", "says", "say",
    "using", "used", "use", "uses", "let", "lets", "under", "while", "amid", "against", "security", "bug", "program",
];

/// Gives news items about the same event the same group, by the rare words their titles share.
pub fn assign(news: &mut [NewsItem]) {
    let words: Vec<HashSet<String>> = news.iter().map(|n| tokens(&n.title)).collect();
    let mut count: HashMap<&str, f32> = HashMap::new();
    for w in words.iter().flatten() {
        *count.entry(w).or_default() += 1.0;
    }
    let total = news.len().max(1) as f32;
    let weight = |w: &str| (1.0 + total / count[w]).ln();
    let norm: Vec<f32> = words.iter().map(|s| s.iter().map(|w| weight(w).powi(2)).sum::<f32>().sqrt()).collect();

    // Oldest first: the first report opens a group and later ones join it.
    let mut order: Vec<usize> = (0..news.len()).collect();
    order.sort_by_key(|i| news[*i].published);
    let mut groups: Vec<Vec<usize>> = vec![];
    let mut by_word: HashMap<&str, Vec<usize>> = HashMap::new();
    let mut by_cve: HashMap<&str, usize> = HashMap::new();
    let mut result = vec![0; news.len()];
    for &i in &order {
        let focused = (1..=MAX_CVES).contains(&news[i].cves.len());
        let same_cve = news[i]
            .cves
            .iter()
            .filter(|_| focused)
            .find_map(|c| by_cve.get(c.as_str()).copied())
            .filter(|g| news[i].published - news[*groups[*g].last().unwrap()].published < 3 * WINDOW);
        let group = same_cve.or_else(|| {
            let near: HashSet<usize> = words[i].iter().filter_map(|w| by_word.get(w.as_str())).flatten().copied().collect();
            near.into_iter()
                .filter(|g| news[i].published - news[groups[*g][0]].published < WINDOW)
                // A source doesn't report one event twice, but it does reuse titles for a series.
                .filter(|g| groups[*g].iter().all(|m| news[*m].source_id != news[i].source_id))
                .map(|g| {
                    // Compare with the first report only, or a group would drift from topic to topic.
                    let m = groups[g][0];
                    let shared: Vec<f32> = words[i].intersection(&words[m]).map(|w| weight(w)).collect();
                    let score = shared.iter().map(|w| w * w).sum::<f32>() / (norm[i] * norm[m]).max(0.001);
                    (g, if shared.len() >= 3 { score } else { 0.0 })
                })
                .filter(|(_, score)| *score >= SIMILAR)
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .map(|(g, _)| g)
        });
        let g = group.unwrap_or_else(|| {
            groups.push(vec![]);
            let g = groups.len() - 1;
            for w in &words[i] {
                by_word.entry(w).or_default().push(g);
            }
            g
        });
        groups[g].push(i);
        result[i] = g;
        if focused {
            for c in &news[i].cves {
                by_cve.entry(c).or_insert(g);
            }
        }
    }
    let names: Vec<String> = groups.iter().map(|g| news[g[0]].id.clone()).collect();
    for (n, g) in news.iter_mut().zip(result) {
        n.group = names[g].clone();
    }
}

fn tokens(title: &str) -> HashSet<String> {
    title
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= 3 && !STOP.contains(w))
        // "hackers" and "hacker" count as the same word
        .map(|w| w.strip_suffix('s').filter(|s| s.len() >= 4 && !s.ends_with('s')).unwrap_or(w).to_string())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: &str, source: &str, title: &str, day: i64, cves: &[&str]) -> NewsItem {
        NewsItem {
            id: id.into(),
            source_id: source.into(),
            title: title.into(),
            published: day * 86_400,
            cves: cves.iter().map(|c| c.to_string()).collect(),
            ..Default::default()
        }
    }

    #[test]
    fn groups_reports_of_one_event() {
        let mut n = vec![
            item("1", "a", "Shai-Hulud worm compromises CrowdStrike npm packages", 1, &[]),
            item("2", "b", "CrowdStrike npm packages compromised by Shai-Hulud worm", 2, &[]),
            item("3", "c", "Chrome zero-day exploited in the wild", 1, &["CVE-1"]),
            item("4", "d", "Google patches actively used browser bug", 2, &["CVE-1"]),
            item("5", "e", "Patch Tuesday fixes everything", 2, &["CVE-1", "CVE-2", "CVE-3", "CVE-4"]),
            item("6", "f", "ISC Stormcast For Monday, December 14th", 1, &[]),
            item("7", "f", "ISC Stormcast For Tuesday, December 15th", 2, &[]),
            item("8", "g", "Shai-Hulud worm compromises CrowdStrike npm packages", 40, &[]),
            item("9", "g", "Hackers target npm packages", 2, &[]),
        ];
        assign(&mut n);
        let g: Vec<&str> = n.iter().map(|n| n.group.as_str()).collect();
        assert_eq!(g, ["1", "1", "3", "3", "5", "6", "7", "8", "9"]);
    }
}
