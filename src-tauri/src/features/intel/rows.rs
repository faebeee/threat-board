//! The intel stream: published advisories and news items, each with how it concerns the projects.
use super::mentions::{Index, Mention, mentions};
use crate::features::{history, software};
use crate::shared::model::*;
use crate::shared::naming::normal_name;
use crate::shared::version;
use serde::Serialize;
use std::collections::HashMap;

/// A published advisory in the intel stream, with whether it concerns the projects.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdvisoryRow {
    #[serde(flatten)]
    advisory: AdvisoryView,
    exploited: bool,
    /// affected | installed | past | uses | none. `uses`: CISA lists it as exploited in tracked software, whose
    /// version is not known to be affected.
    status: &'static str,
    /// Folder ids the status refers to.
    folders: Vec<String>,
    /// Names of the tracked software it concerns.
    products: Vec<String>,
}

/// The advisory as the UI shows it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AdvisoryView {
    id: String,
    cve: Option<String>,
    summary: String,
    description: String,
    severity: String,
    kind: String,
    published: String,
    url: String,
    packages: Vec<String>,
}

/// A news item with what it names that concerns the projects.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewsRow {
    #[serde(flatten)]
    item: NewsItem,
    mentions: Vec<Mention>,
}

/// Every advisory, with whether a project is affected, has the package at another version, or held a malicious
/// version earlier.
pub fn advisory_rows(s: &State, index: &Index) -> Vec<AdvisoryRow> {
    let mut installed: HashMap<(&str, String), Vec<(&str, &str)>> = HashMap::new();
    let machine = s.machine_folder();
    for f in s.folders.iter().chain(machine.as_ref()) {
        for p in &f.scan.packages {
            installed.entry((&p.ecosystem, normal_name(&p.ecosystem, &p.name))).or_default().push((&f.id, &p.version));
        }
    }

    s.advisories
        .iter()
        .map(|a| {
            let (mut affected, mut present) = (vec![], vec![]);
            for p in &a.packages {
                for (folder, v) in installed.get(&(p.ecosystem.as_str(), p.name.clone())).into_iter().flatten() {
                    let list = if version::in_range(v, &p.range) { &mut affected } else { &mut present };
                    if !list.contains(&folder.to_string()) {
                        list.push(folder.to_string());
                    }
                }
            }
            if let Some(f) = a.cve.as_deref().and_then(|c| index.1.get(c)) {
                affected.extend(f.iter().filter(|f| !affected.contains(f)).cloned().collect::<Vec<_>>());
            }
            // Only malicious versions matter once they are gone: they ran when they were installed.
            let past: Vec<String> = if a.kind == "malware" {
                s.folders
                    .iter()
                    .filter(|f| a.packages.iter().any(|p| !history::past(s, &f.id, &p.ecosystem, &p.name, &p.range).is_empty()))
                    .map(|f| f.id.clone())
                    .collect()
            } else {
                vec![]
            };
            let hit = a.cve.as_deref().map(|c| software::cve_products(s, c)).unwrap_or_default();
            let used = a.cve.as_ref().and_then(|c| s.kev.get(c)).map(|k| software::kev_products(s, k)).unwrap_or_default();
            // A project whose software is vulnerable is as affected as one with a vulnerable package.
            for f in folders_of(&hit) {
                if !affected.contains(&f) {
                    affected.push(f);
                }
            }
            let (mut status, mut folders) = match (affected.is_empty(), present.is_empty(), past.is_empty()) {
                (false, ..) => ("affected", affected),
                (_, _, false) => ("past", past),
                (_, false, _) => ("installed", present),
                _ => ("none", vec![]),
            };
            let mut products: Vec<String> = vec![];
            for p in hit.iter().chain(&used) {
                if !products.contains(&p.name) {
                    products.push(p.name.clone());
                }
            }
            if status == "none" && !used.is_empty() {
                status = "uses";
                folders = folders_of(&used);
            }
            let mut names: Vec<String> = vec![];
            for p in &a.packages {
                if !names.contains(&p.name) {
                    names.push(p.name.clone());
                }
            }
            AdvisoryRow {
                exploited: a.kind == "exploited" || a.cve.as_ref().is_some_and(|c| s.kev.contains_key(c)),
                status,
                folders,
                products,
                advisory: AdvisoryView {
                    id: a.id.clone(),
                    cve: a.cve.clone(),
                    summary: a.summary.clone(),
                    description: a.description.clone(),
                    severity: a.severity.clone(),
                    kind: a.kind.clone(),
                    published: a.published.clone(),
                    url: a.url.clone(),
                    packages: names,
                },
            }
        })
        .collect()
}

/// The projects tracked products belong to, each once; `SOFTWARE` for those without one.
fn folders_of(products: &[&Product]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for p in products {
        let id = if p.folder_id.is_empty() { SOFTWARE } else { &p.folder_id };
        if !out.iter().any(|x| x == id) {
            out.push(id.into());
        }
    }
    out
}

/// Every news item, with the CVEs and packages it names that concern the projects, and the tracked software.
pub fn news_rows(s: &State, index: &Index) -> Vec<NewsRow> {
    let matcher = software::Matcher::new(&s.products);
    s.news
        .iter()
        .map(|n| {
            let mut found = mentions(n, index);
            found.extend(product_mentions(s, &matcher, n));
            NewsRow { item: n.clone(), mentions: found }
        })
        .collect()
}

/// The tracked software a news item names, or whose vendor feed it comes from.
fn product_mentions(s: &State, matcher: &software::Matcher, n: &NewsItem) -> Vec<Mention> {
    let text = format!("{} {}", n.title, n.summary);
    let mut ids = matcher.find(&text);
    let source = s.sources.iter().find(|x| x.id == n.source_id);
    if let Some(p) = software::from_feed(source, &s.products, &text)
        && !ids.contains(&p.id.as_str())
    {
        ids.insert(0, &p.id);
    }
    ids.into_iter()
        .filter_map(|id| {
            let tracked: Vec<&Product> = s.products.iter().filter(|p| p.id == id).collect();
            let p = tracked.first()?;
            let finding =
                n.cves.iter().any(|c| software::cve_products(s, c).iter().any(|x| x.id == id) || s.kev.get(c).is_some_and(|k| software::kev_names(id, k)));
            Some(Mention { label: p.name.clone(), finding, folders: folders_of(&tracked), product: true })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_which_projects_an_advisory_concerns() {
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.packages.push(Installed { ecosystem: "npm".into(), name: "a".into(), version: "1.0.0".into(), ..Default::default() });
        f.scan.packages.push(Installed { ecosystem: "npm".into(), name: "b".into(), version: "3.0.0".into(), ..Default::default() });
        let mut s = State { folders: vec![f], ..Default::default() };
        let pkg = |name: &str, range: &str| AdvisoryPackage { ecosystem: "npm".into(), name: name.into(), range: range.into(), fixed: None };
        s.advisories = vec![
            Advisory { id: "A".into(), packages: vec![pkg("a", "< 2.0.0")], ..Default::default() },
            Advisory { id: "B".into(), packages: vec![pkg("b", "< 2.0.0"), pkg("b", ">= 9")], ..Default::default() },
            Advisory { id: "C".into(), packages: vec![pkg("z", "< 1")], ..Default::default() },
        ];
        let index = super::super::mentions::index(&s, &[]);
        let rows = advisory_rows(&s, &index);
        let got: Vec<_> = rows.iter().map(|r| (r.status, r.folders.clone(), r.advisory.packages.len())).collect();
        assert_eq!(got, [("affected", vec!["f".to_string()], 1), ("installed", vec!["f".to_string()], 1), ("none", vec![], 1)]);
        s.news.push(NewsItem { id: "n".into(), title: "a".into(), ..Default::default() });
        assert_eq!(news_rows(&s, &index).len(), 1);
    }

    #[test]
    fn finds_tracked_software_in_news_and_exploited_flaws() {
        let mut s = State::default();
        s.products.push(Product { id: "grafana".into(), name: "Grafana".into(), version: "11.0.0".into(), ..Default::default() });
        s.kev.insert("CVE-7".into(), Kev { vendor: "Grafana Labs".into(), product: "Grafana".into(), ..Default::default() });
        s.product_checks.insert(
            "grafana@11.0.0".into(),
            ProductCheck {
                version: "11.0.0".into(),
                vulns: vec![ProductVuln { id: "CVE-8".into(), cve: Some("CVE-8".into()), ..Default::default() }],
                ..Default::default()
            },
        );
        s.advisories = vec![
            Advisory { id: "kev".into(), cve: Some("CVE-7".into()), ..Default::default() },
            Advisory { id: "hit".into(), cve: Some("CVE-8".into()), ..Default::default() },
            Advisory { id: "other".into(), cve: Some("CVE-9".into()), ..Default::default() },
        ];
        let index = super::super::mentions::index(&s, &[]);
        let rows = advisory_rows(&s, &index);
        let got: Vec<_> = rows.iter().map(|r| (r.status, r.folders.clone(), r.products.clone())).collect();
        let you = || vec![SOFTWARE.to_string()];
        assert_eq!(got, [("uses", you(), vec!["Grafana".to_string()]), ("affected", you(), vec!["Grafana".to_string()]), ("none", vec![], vec![])]);

        // Connected to a project, it concerns that project; another one with an older version is only told by CISA.
        s.products[0].folder_id = "shop".into();
        s.products.push(Product { folder_id: "api".into(), version: "10.0.0".into(), ..s.products[0].clone() });
        let got: Vec<_> = advisory_rows(&s, &index).iter().map(|r| (r.status, r.folders.join(" "))).collect();
        assert_eq!(got, [("uses", "shop api".to_string()), ("affected", "shop".into()), ("none", String::new())]);

        s.sources.push(Source { id: "rss:g".into(), product: Some("grafana".into()), ..Default::default() });
        s.news = vec![
            NewsItem { id: "named".into(), title: "Grafana fixes a flaw".into(), ..Default::default() },
            NewsItem {
                id: "feed".into(),
                source_id: "rss:g".into(),
                title: "Security release 11.0.1".into(),
                cves: vec!["CVE-7".into()],
                ..Default::default()
            },
            NewsItem { id: "none".into(), title: "Nothing here".into(), ..Default::default() },
        ];
        let got: Vec<Vec<(String, bool, bool)>> =
            news_rows(&s, &index).iter().map(|r| r.mentions.iter().map(|m| (m.label.clone(), m.finding, m.product)).collect()).collect();
        assert_eq!(got, [vec![("Grafana".to_string(), false, true)], vec![("Grafana".to_string(), true, true)], vec![]]);
    }
}
