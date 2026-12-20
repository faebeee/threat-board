//! The intel stream: published advisories and news items, each with how it concerns the projects.
use super::mentions::{Index, Mention, mentions};
use crate::features::history;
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
    /// affected | installed | past | none
    status: &'static str,
    /// Folder ids the status refers to.
    folders: Vec<String>,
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
            let (status, folders) = match (affected.is_empty(), present.is_empty(), past.is_empty()) {
                (false, ..) => ("affected", affected),
                (_, _, false) => ("past", past),
                (_, false, _) => ("installed", present),
                _ => ("none", vec![]),
            };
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

/// Every news item, with the CVEs and packages it names that concern the projects.
pub fn news_rows(s: &State, index: &Index) -> Vec<NewsRow> {
    s.news.iter().map(|n| NewsRow { item: n.clone(), mentions: mentions(n, index) }).collect()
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
}
