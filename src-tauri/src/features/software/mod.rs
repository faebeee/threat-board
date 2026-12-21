//! Software you use: third-party apps, tools, platforms and services outside the lockfiles, such as 1Password,
//! Docker or Kubernetes. The user tracks them from a catalog or by name; the app finds them on this computer and in
//! the projects' files and suggests them; and they are matched against the news, CISA's list of exploited
//! vulnerabilities, their vendor's feed, OSV, the National Vulnerability Database and endoflife.date.
mod catalog;
mod detect;
mod lookups;
mod matching;

pub use catalog::{CATALOG, get as entry};
pub use detect::{computer as detect_computer, file as detect_file, images as detect_images};
pub use lookups::{due, lookup, version_of};
pub use matching::{Matcher, from_feed, kev_names};

use crate::features::eol;
use crate::shared::findings::{AddRisk, severity};
use crate::shared::model::*;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// What the user asked to track: an entry of the catalog, or a product of their own by name.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TrackInput {
    /// A catalog id; empty for a product of the user's own.
    pub catalog: String,
    pub name: String,
    /// More words that name it in news, for a product of the user's own.
    pub names: Vec<String>,
    pub version: String,
    /// computer | infrastructure | projects
    pub scope: String,
}

const SCOPES: &[&str] = &["computer", "infrastructure", "projects"];

/// A slug of a name, for the id of a product of the user's own: "Acme VPN" becomes `custom:acme-vpn`.
fn custom_id(name: &str) -> String {
    let slug: String = name.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { '-' }).collect();
    format!("custom:{}", slug.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-"))
}

/// Starts tracking a product, with its vendor's feed as a news source when the catalog has one and it is not a
/// source already. Returns the product's id and the source that was added.
pub fn track(s: &mut State, input: TrackInput, at: i64) -> Result<(String, Option<Source>), String> {
    let scope = if SCOPES.contains(&input.scope.as_str()) { input.scope.clone() } else { "computer".into() };
    let (id, name, names) = match entry(&input.catalog) {
        Some(e) => (e.id.to_string(), e.name.to_string(), vec![]),
        None if !input.catalog.is_empty() => return Err("That product is not in the catalog".into()),
        None => {
            let name = input.name.trim().to_string();
            if name.chars().filter(|c| c.is_alphanumeric()).count() < 2 {
                return Err("Give the software a name of at least two letters or digits".into());
            }
            let names = input.names.iter().map(|n| n.trim().to_string()).filter(|n| !n.is_empty() && *n != name).collect();
            (custom_id(&name), name, names)
        }
    };
    if s.products.iter().any(|p| p.id == id) {
        return Err(format!("{name} is already in your software"));
    }
    s.products.push(Product { id: id.clone(), name, names, version: input.version.trim().to_string(), scope, added: at });
    s.ignored_products.remove(&id);
    let feed = entry(&id).and_then(|e| e.feed).filter(|(url, _)| !s.sources.iter().any(|x| x.target == *url));
    let source = feed.map(|(url, _)| Source {
        // The same id `intel::new_source` gives a feed, so the source cannot be added twice.
        id: format!("rss:{url}"),
        kind: "rss".into(),
        name: format!("{} security", s.products.last().map(|p| p.name.as_str()).unwrap_or_default()),
        target: url.into(),
        enabled: true,
        product: Some(id.clone()),
        ..Default::default()
    });
    if let Some(src) = &source {
        s.sources.push(src.clone());
    }
    Ok((id, source))
}

/// Changes the version and where a tracked product is used. An empty version means the one found on this computer.
pub fn update(s: &mut State, id: &str, version: &str, scope: &str) -> Result<(), String> {
    let p = s.products.iter_mut().find(|p| p.id == id).ok_or("That software is not tracked")?;
    p.version = version.trim().to_string();
    if SCOPES.contains(&scope) {
        p.scope = scope.into();
    }
    Ok(())
}

/// Stops tracking a product, with the source added for it, that source's news and the product's lookups.
pub fn untrack(s: &mut State, id: &str) {
    s.products.retain(|p| p.id != id);
    s.product_checks.remove(id);
    let gone: Vec<String> = s.sources.iter().filter(|x| x.product.as_deref() == Some(id)).map(|x| x.id.clone()).collect();
    s.sources.retain(|x| !gone.contains(&x.id));
    s.news.retain(|n| !gone.contains(&n.source_id));
}

/// Stops suggesting a product the app found.
pub fn ignore(s: &mut State, id: &str) {
    s.ignored_products.insert(id.to_string());
}

/// The endoflife.date products of the tracked software, whose support dates are loaded with the others.
pub fn eol_products(s: &State) -> Vec<&'static str> {
    s.products.iter().filter_map(|p| entry(&p.id)?.eol).collect()
}

/// The tracked products an entry of CISA's list is about.
pub fn kev_products<'a>(s: &'a State, k: &Kev) -> Vec<&'a Product> {
    s.products.iter().filter(|p| kev_names(&p.id, k)).collect()
}

/// The tracked products a CVE affects at their tracked version, by the last lookup.
pub fn cve_products<'a>(s: &'a State, cve: &str) -> Vec<&'a Product> {
    s.products
        .iter()
        .filter(|p| s.product_checks.get(&p.id).is_some_and(|c| c.version == version_of(s, p) && c.vulns.iter().any(|v| v.cve.as_deref() == Some(cve))))
        .collect()
}

/// Projects whose files show they use each product of the catalog: product id -> folder ids.
fn used_in(s: &State) -> BTreeMap<&str, Vec<String>> {
    let mut out: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    for f in &s.folders {
        for u in &f.scan.threats.products {
            let list = out.entry(u.id.as_str()).or_default();
            if !list.contains(&f.id) {
                list.push(f.id.clone());
            }
        }
    }
    out
}

/// A tracked product as Settings and the board show it.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProductView {
    pub id: String,
    pub name: String,
    /// app | tool | platform | service | custom
    pub kind: &'static str,
    /// The version that is checked: the one set, else the one found.
    pub version: String,
    /// The version the user set.
    pub set_version: String,
    /// The version found on this computer, and where.
    pub found_version: String,
    pub found_at: String,
    pub scope: String,
    /// Projects whose files show they use it.
    pub projects: Vec<String>,
    /// What is checked for it: news, cisa, feed, osv, nvd, support.
    pub covers: Vec<&'static str>,
    pub names: Vec<String>,
    /// When its vulnerabilities were last looked up, and why that failed.
    pub checked: i64,
    pub error: Option<String>,
    pub vulnerabilities: usize,
    /// "Support for 1.28 ended on 28 June 2025", when it ended or ends within 90 days.
    pub support: Option<String>,
    /// A newer release of its line, when endoflife.date knows one.
    pub latest: Option<String>,
}

/// Software of the catalog found on this computer or in a project, not tracked and not set aside.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub id: String,
    pub name: String,
    pub kind: &'static str,
    pub version: String,
    /// The app bundle or command it was found as, when on this computer.
    pub place: String,
    pub projects: Vec<String>,
}

/// An entry of the catalog, for the picker.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CatalogItem {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: &'static str,
    /// The words it is recognised by, for searching.
    pub names: Vec<&'static str>,
}

/// Everything Settings and the board show about the software you use.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SoftwareView {
    pub products: Vec<ProductView>,
    pub suggestions: Vec<Suggestion>,
    pub catalog: Vec<CatalogItem>,
}

/// The release line a version belongs to on endoflife.date, if its product is there.
fn cycle_for<'a>(s: &'a State, id: &str, version: &str) -> Option<(&'static str, &'a Cycle)> {
    let product = entry(id)?.eol?;
    Some((product, eol::cycle_of(s.cycles.get(product)?, version)?))
}

/// A newer release of the line `version` belongs to.
fn latest_of(c: &Cycle, version: &str) -> Option<String> {
    (!c.latest.is_empty() && crate::shared::version::compare(version, &c.latest).is_lt()).then(|| c.latest.clone())
}

/// What Settings and the board show: the tracked products, the suggestions and the catalog.
pub fn view(s: &State) -> SoftwareView {
    let used = used_in(s);
    let products = s
        .products
        .iter()
        .map(|p| {
            let e = entry(&p.id);
            let version = version_of(s, p);
            let found = s.found.iter().find(|f| f.id == p.id);
            let check = s.product_checks.get(&p.id).filter(|c| c.version == version);
            let mut covers = vec!["news"];
            if let Some(e) = e {
                for (has, what) in [
                    (!e.kev.is_empty(), "cisa"),
                    (e.feed.is_some(), "feed"),
                    (e.osv.is_some(), "osv"),
                    (e.cpe.is_some() && s.settings.nvd, "nvd"),
                    (e.eol.is_some(), "support"),
                ] {
                    if has {
                        covers.push(what);
                    }
                }
            }
            let cycle = cycle_for(s, &p.id, &version);
            ProductView {
                id: p.id.clone(),
                name: p.name.clone(),
                kind: e.map_or("custom", |e| e.kind),
                set_version: p.version.clone(),
                found_version: found.map(|f| f.version.clone()).unwrap_or_default(),
                found_at: found.map(|f| f.place.clone()).unwrap_or_default(),
                scope: p.scope.clone(),
                projects: used.get(p.id.as_str()).cloned().unwrap_or_default(),
                covers,
                names: e.map_or_else(|| p.names.clone(), |e| e.names.iter().chain(e.exact).map(|n| n.to_string()).collect()),
                checked: check.map_or(0, |c| c.checked),
                error: s.product_checks.get(&p.id).and_then(|c| c.error.clone()),
                vulnerabilities: check.map_or(0, |c| c.vulns.len()),
                support: cycle.and_then(|(_, c)| {
                    let (over, when) = eol::support(c)?;
                    Some(format!("Support for {} {} {when}", c.cycle, if over { "ended" } else { "ends" }))
                }),
                latest: cycle.and_then(|(_, c)| latest_of(c, &version)),
                version,
            }
        })
        .collect();
    let tracked = |id: &str| s.products.iter().any(|p| p.id == id) || s.ignored_products.contains(id);
    let mut suggestions: Vec<Suggestion> = vec![];
    for f in s.found.iter().filter(|f| !tracked(&f.id)) {
        let Some(e) = entry(&f.id) else { continue };
        suggestions.push(Suggestion {
            id: e.id.into(),
            name: e.name.into(),
            kind: e.kind,
            version: f.version.clone(),
            place: f.place.clone(),
            projects: used.get(e.id).cloned().unwrap_or_default(),
        });
    }
    for (id, projects) in &used {
        if tracked(id) || suggestions.iter().any(|x| x.id == *id) {
            continue;
        }
        let Some(e) = entry(id) else { continue };
        suggestions.push(Suggestion {
            id: e.id.into(),
            name: e.name.into(),
            kind: e.kind,
            version: String::new(),
            place: String::new(),
            projects: projects.clone(),
        });
    }
    suggestions.sort_by_key(|x| x.name.to_lowercase());
    let catalog =
        CATALOG.iter().map(|e| CatalogItem { id: e.id, name: e.name, kind: e.kind, names: e.names.iter().chain(e.exact).copied().collect() }).collect();
    SoftwareView { products, suggestions, catalog }
}

/// The risks of the tracked software: vulnerabilities of its version, the end of its support, and newer releases
/// of its line.
pub fn risks(s: &State, add: &mut AddRisk) {
    for p in &s.products {
        let version = version_of(s, p);
        if version.is_empty() {
            continue;
        }
        let place = vec![];
        if let Some(check) = s.product_checks.get(&p.id).filter(|c| c.version == version) {
            for v in &check.vulns {
                let exploited = v.cve.as_ref().is_some_and(|c| s.kev.contains_key(c));
                let name = v.cve.clone().unwrap_or_else(|| v.id.clone());
                let summary = if v.summary.is_empty() { "A vulnerability".to_string() } else { v.summary.trim_end_matches('.').to_string() };
                add(
                    "software",
                    format!("{}|{}", p.id, v.id),
                    if exploited { "critical" } else { severity(&v.severity) },
                    format!("{} {version}: {name}", p.name),
                    format!("{summary}.{}", if exploited { " CISA lists it as exploited in attacks." } else { "" }),
                    match &v.fixed {
                        Some(f) => format!("Update {} to {f} or later.", p.name),
                        None => {
                            format!("No fixed version is known yet. Follow {}'s security announcements and limit who can reach it until there is one.", p.name)
                        }
                    },
                    place.clone(),
                    v.url.clone(),
                );
            }
        }
        let Some((product, c)) = cycle_for(s, &p.id, &version) else { continue };
        if let Some((over, when)) = eol::support(c) {
            let newest = s.cycles[product].iter().find(|c| eol::support(c).is_none()).map(|c| c.cycle.clone());
            add(
                "eol",
                format!("{}@{}", p.id, c.cycle),
                if over { "moderate" } else { "low" },
                format!("{} {} {}", p.name, c.cycle, if over { "no longer gets security fixes" } else { "loses support soon" }),
                format!("Support {} {when}. New vulnerabilities found after that stay open.", if over { "ended" } else { "ends" }),
                newest.map_or("Move to a supported version.".into(), |n| format!("Move to a supported version. The newest is {n}.")),
                place.clone(),
                format!("https://endoflife.date/{product}"),
            );
        } else if let Some(latest) = latest_of(c, &version) {
            add(
                "software",
                format!("{}|update", p.id),
                "low",
                format!("{} {latest} is available", p.name),
                format!("You use {version}. Newer releases of the {} line usually carry fixes, often for security.", c.cycle),
                format!("Update {} to {latest}.", p.name),
                place,
                format!("https://endoflife.date/{product}"),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(catalog: &str, name: &str) -> TrackInput {
        TrackInput { catalog: catalog.into(), name: name.into(), ..Default::default() }
    }

    #[test]
    fn tracks_catalog_and_own_products_with_their_vendor_feed() {
        let mut s = State::default();
        let (id, source) = track(&mut s, input("docker-desktop", ""), 5).unwrap();
        assert_eq!(id, "docker-desktop");
        let source = source.unwrap();
        assert_eq!((source.product.as_deref(), source.name.as_str()), (Some("docker-desktop"), "Docker Desktop security"));
        assert_eq!(s.sources.len(), 1);
        assert_eq!(track(&mut s, input("docker-desktop", ""), 6).unwrap_err(), "Docker Desktop is already in your software");
        let own = TrackInput { names: vec!["acme gateway".into(), " ".into()], scope: "infrastructure".into(), ..input("", "  Acme VPN ") };
        let (id, source) = track(&mut s, own, 7).unwrap();
        assert_eq!((id.as_str(), source.is_none()), ("custom:acme-vpn", true));
        assert_eq!(
            (s.products[1].name.as_str(), s.products[1].names.clone(), s.products[1].scope.as_str()),
            ("Acme VPN", vec!["acme gateway".to_string()], "infrastructure")
        );
        assert!(track(&mut s, input("", "x"), 8).is_err());
        assert!(track(&mut s, input("nope", ""), 8).is_err());
        // A feed that is already a source is not added twice.
        s.sources.push(Source {
            id: "rss:k".into(),
            target: "https://kubernetes.io/docs/reference/issues-security/official-cve-feed/feed.xml".into(),
            ..Default::default()
        });
        assert!(track(&mut s, input("kubernetes", ""), 9).unwrap().1.is_none());
    }

    #[test]
    fn untracking_removes_the_feed_added_for_it_and_its_news() {
        let mut s = State::default();
        let (_, source) = track(&mut s, input("tailscale", ""), 1).unwrap();
        s.news.push(NewsItem { id: "n".into(), source_id: source.unwrap().id, ..Default::default() });
        s.product_checks.insert("tailscale".into(), ProductCheck::default());
        untrack(&mut s, "tailscale");
        assert!(s.products.is_empty() && s.sources.is_empty() && s.news.is_empty() && s.product_checks.is_empty());
        update(&mut s, "tailscale", "1", "computer").unwrap_err();
    }

    #[test]
    fn suggests_what_was_found_and_not_tracked_or_set_aside() {
        let mut s = State {
            found: vec![
                FoundProduct { id: "1password".into(), version: "8.10.30".into(), place: "/Applications/1Password.app".into() },
                FoundProduct { id: "docker".into(), version: "27.1.1".into(), place: "docker".into() },
            ],
            ..Default::default()
        };
        s.folders.push(Folder { id: "/w/shop".into(), ..Default::default() });
        s.folders[0].scan.threats.products =
            vec![ProductUse { id: "kubernetes".into(), path: "k8s/deploy.yaml".into() }, ProductUse { id: "docker".into(), path: "Dockerfile".into() }];
        track(&mut s, input("docker", ""), 1).unwrap();
        ignore(&mut s, "kubernetes");
        let v = view(&s);
        assert_eq!(v.suggestions.iter().map(|x| (x.id.as_str(), x.version.as_str())).collect::<Vec<_>>(), [("1password", "8.10.30")]);
        let docker = &v.products[0];
        assert_eq!((docker.version.as_str(), docker.found_at.as_str(), docker.projects.clone()), ("27.1.1", "docker", vec!["/w/shop".to_string()]));
        assert_eq!(docker.covers, ["news", "support"]);
        assert_eq!(v.catalog.len(), CATALOG.len());
        // Tracking a set-aside product brings it back.
        track(&mut s, input("kubernetes", ""), 2).unwrap();
        assert!(!s.ignored_products.contains("kubernetes"));
    }

    #[test]
    fn reports_vulnerabilities_end_of_support_and_newer_releases() {
        let mut s = State::default();
        track(&mut s, TrackInput { version: "1.28.3".into(), ..input("kubernetes", "") }, 1).unwrap();
        track(&mut s, TrackInput { version: "8.10.30".into(), ..input("1password", "") }, 1).unwrap();
        track(&mut s, TrackInput { version: "27.1.1".into(), ..input("docker", "") }, 1).unwrap();
        s.cycles.insert(
            "kubernetes".into(),
            vec![
                Cycle { cycle: "1.31".into(), eol: "2999-01-01".into(), ..Default::default() },
                Cycle { cycle: "1.28".into(), eol: "past".into(), ..Default::default() },
            ],
        );
        s.cycles.insert("docker-engine".into(), vec![Cycle { cycle: "27.1".into(), eol: "2999-01-01".into(), latest: "27.1.2".into(), ..Default::default() }]);
        let vuln = ProductVuln {
            id: "CVE-2026-1".into(),
            cve: Some("CVE-2026-1".into()),
            summary: "Autofill leak.".into(),
            severity: "high".into(),
            fixed: Some("8.10.36".into()),
            ..Default::default()
        };
        s.product_checks.insert("1password".into(), ProductCheck { version: "8.10.30".into(), vulns: vec![vuln], ..Default::default() });
        s.kev.insert("CVE-2026-1".into(), Kev::default());
        let mut got = vec![];
        risks(&s, &mut |kind, id, sev, title, detail, advice, _, _| got.push((kind, id, sev, title, detail, advice)));
        assert_eq!(got[0].0, "eol");
        assert_eq!(got[0].3, "Kubernetes 1.28 no longer gets security fixes");
        assert_eq!(got[1].1, "1password|CVE-2026-1");
        assert_eq!((got[1].2, got[1].3.as_str()), ("critical", "1Password 8.10.30: CVE-2026-1"));
        assert_eq!(got[1].4, "Autofill leak. CISA lists it as exploited in attacks.");
        assert_eq!(got[1].5, "Update 1Password to 8.10.36 or later.");
        assert_eq!((got[2].1.as_str(), got[2].3.as_str()), ("docker|update", "Docker Engine 27.1.2 is available"));
        assert_eq!(cve_products(&s, "CVE-2026-1").len(), 1);
        assert_eq!(eol_products(&s), ["kubernetes", "docker-engine"]);
        // A lookup for another version no longer counts.
        update(&mut s, "1password", "8.10.36", "computer").unwrap();
        assert!(cve_products(&s, "CVE-2026-1").is_empty());
        let v = view(&s);
        assert_eq!(v.products[0].support.as_deref(), Some("Support for 1.28 ended some time ago"));
        assert_eq!(v.products[2].latest.as_deref(), Some("27.1.2"));
    }
}
