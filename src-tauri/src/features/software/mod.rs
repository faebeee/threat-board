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
pub use lookups::{check_key, check_of, due, lookup, version_of};
pub use matching::{Matcher, from_feed, kev_names};

use crate::features::eol;
use crate::shared::findings::{AddRisk, severity};
use crate::shared::model::*;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// What the user asked to track: an entry of the catalog, or a product of their own by name.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TrackInput {
    /// The project that uses it.
    pub folder_id: String,
    /// A catalog id; empty for a product of the user's own.
    pub catalog: String,
    pub name: String,
    /// More words that name it in news, for a product of the user's own.
    pub names: Vec<String>,
    pub version: String,
}

/// A slug of a name, for the id of a product of the user's own: "Acme VPN" becomes `custom:acme-vpn`.
fn custom_id(name: &str) -> String {
    let slug: String = name.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { '-' }).collect();
    format!("custom:{}", slug.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-"))
}

/// Starts tracking a product in a project, with its vendor's feed as a news source when the catalog has one and it
/// is not a source already. Returns the product's id and the source that was added.
pub fn track(s: &mut State, input: TrackInput, at: i64) -> Result<(String, Option<Source>), String> {
    let Some(folder) = s.folders.iter().find(|f| f.id == input.folder_id) else { return Err("Choose the project that uses this software".into()) };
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
    if s.products.iter().any(|p| p.id == id && p.folder_id == input.folder_id) {
        return Err(format!("{name} is already tracked in {}", folder.name));
    }
    s.products.push(Product { id: id.clone(), folder_id: input.folder_id, name, names, version: input.version.trim().to_string(), added: at });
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

/// Changes the version a project uses. An empty version means the one found on this computer.
pub fn update(s: &mut State, folder_id: &str, id: &str, version: &str) -> Result<(), String> {
    let p = s.products.iter_mut().find(|p| p.id == id && p.folder_id == folder_id).ok_or("That software is not tracked")?;
    p.version = version.trim().to_string();
    Ok(())
}

/// Stops tracking a product in a project (an empty `folder_id` for one that is not connected yet). When no other
/// project tracks it, the source added for it and that source's news go too.
pub fn untrack(s: &mut State, folder_id: &str, id: &str) {
    s.products.retain(|p| p.id != id || p.folder_id != folder_id);
    drop_unused(s);
}

/// Forgets the software of a project that is no longer monitored.
pub fn forget_project(s: &mut State, folder_id: &str) {
    s.products.retain(|p| p.folder_id != folder_id);
    drop_unused(s);
}

/// Removes the sources added for products no project tracks any more, with their news.
fn drop_unused(s: &mut State) {
    let tracked: BTreeSet<&str> = s.products.iter().map(|p| p.id.as_str()).collect();
    let gone: Vec<String> = s.sources.iter().filter(|x| x.product.as_deref().is_some_and(|id| !tracked.contains(id))).map(|x| x.id.clone()).collect();
    s.sources.retain(|x| !gone.contains(&x.id));
    s.news.retain(|n| !gone.contains(&n.source_id));
}

/// Moves software without a project into the given ones, each with its own copy at the version it had. What the user
/// decided about its findings and what they have seen moves along.
pub fn connect(s: &mut State, id: &str, folder_ids: &[String]) -> Result<(), String> {
    let at = s.products.iter().position(|p| p.id == id && p.folder_id.is_empty()).ok_or("That software is already connected to a project")?;
    let folders: Vec<String> = s.folders.iter().filter(|f| folder_ids.contains(&f.id)).map(|f| f.id.clone()).collect();
    if folders.is_empty() {
        return Err("Choose at least one project".into());
    }
    let product = s.products.remove(at);
    for folder in &folders {
        if !s.products.iter().any(|p| p.id == id && p.folder_id == *folder) {
            s.products.push(Product { folder_id: folder.clone(), ..product.clone() });
        }
    }
    // Findings are kept under `folder|risk|software:id|…` and `folder|risk|eol:id@…`.
    let prefixes = [format!("{SOFTWARE}|risk|software:{id}|"), format!("{SOFTWARE}|risk|eol:{id}@")];
    let moved = |key: &String| {
        let rest = key.strip_prefix(SOFTWARE).filter(|_| prefixes.iter().any(|p| key.starts_with(p)))?;
        Some(folders.iter().map(|f| (f.clone(), format!("{f}{rest}"))).collect::<Vec<_>>())
    };
    for (key, d) in s.dismissed.clone() {
        for (_, to) in moved(&key).into_iter().flatten() {
            s.dismissed.entry(to).or_insert_with(|| d.clone());
            s.dismissed.remove(&key);
        }
    }
    for items in s.seen.as_mut().map(|x| &mut x.items).into_iter().chain(s.open.as_mut()) {
        for (key, item) in items.clone() {
            for (folder, to) in moved(&key).into_iter().flatten() {
                items.entry(to).or_insert_with(|| SeenItem { folder_id: folder, ..item.clone() });
                items.remove(&key);
            }
        }
    }
    for key in s.notified.clone() {
        for (_, to) in moved(&key).into_iter().flatten() {
            s.notified.insert(to);
            s.notified.remove(&key);
        }
    }
    Ok(())
}

/// Connects software that was tracked before projects had their own to the projects whose files show they use it.
/// What no project shows stays unconnected, and is still checked, until the user connects it.
pub fn connect_used(s: &mut State) {
    let used: Vec<(String, Vec<String>)> = {
        let used = used_in(s);
        s.products.iter().filter(|p| p.folder_id.is_empty()).filter_map(|p| Some((p.id.clone(), used.get(p.id.as_str())?.clone()))).collect()
    };
    for (id, folders) in used {
        let _ = connect(s, &id, &folders);
    }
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
    s.products.iter().filter(|p| check_of(s, p).is_some_and(|c| c.vulns.iter().any(|v| v.cve.as_deref() == Some(cve)))).collect()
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

/// A tracked product as the project settings and the board show it.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProductView {
    pub id: String,
    /// The project it belongs to; empty while it is not connected to one.
    pub folder_id: String,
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

/// Software of the catalog that a project shows it uses but does not track, or that is on this computer and tracked
/// nowhere. Not what was set aside.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub id: String,
    pub name: String,
    pub kind: &'static str,
    pub version: String,
    /// The app bundle or command it was found as on this computer; empty when it is not there or tracked somewhere.
    pub place: String,
    /// The projects whose files show they use it and that do not track it.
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

/// Everything the board shows about the software you use.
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

/// What the board shows: the tracked products, the suggestions and the catalog.
pub fn view(s: &State) -> SoftwareView {
    let used = used_in(s);
    let products = s
        .products
        .iter()
        .map(|p| {
            let e = entry(&p.id);
            let version = version_of(s, p);
            let found = s.found.iter().find(|f| f.id == p.id);
            let check = check_of(s, p);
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
                folder_id: p.folder_id.clone(),
                name: p.name.clone(),
                kind: e.map_or("custom", |e| e.kind),
                set_version: p.version.clone(),
                found_version: found.map(|f| f.version.clone()).unwrap_or_default(),
                found_at: found.map(|f| f.place.clone()).unwrap_or_default(),
                projects: used.get(p.id.as_str()).cloned().unwrap_or_default(),
                covers,
                names: e.map_or_else(|| p.names.clone(), |e| e.names.iter().chain(e.exact).map(|n| n.to_string()).collect()),
                checked: check.map_or(0, |c| c.checked),
                error: check.and_then(|c| c.error.clone()),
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
    let mut suggestions: Vec<Suggestion> = vec![];
    for e in CATALOG.iter().filter(|e| !s.ignored_products.contains(e.id)) {
        let by = |folder: &str| s.products.iter().any(|p| p.id == e.id && p.folder_id == folder);
        let projects: Vec<String> = used.get(e.id).into_iter().flatten().filter(|f| !by(f)).cloned().collect();
        let anywhere = s.products.iter().any(|p| p.id == e.id);
        let found = s.found.iter().find(|f| f.id == e.id);
        let place = found.filter(|_| !anywhere).map(|f| f.place.clone()).unwrap_or_default();
        // Software that waits to be connected is offered there, not as a suggestion.
        if by("") || (projects.is_empty() && place.is_empty()) {
            continue;
        }
        let version = found.map(|f| f.version.clone()).unwrap_or_default();
        suggestions.push(Suggestion { id: e.id.into(), name: e.name.into(), kind: e.kind, version, place, projects });
    }
    suggestions.sort_by_key(|x| x.name.to_lowercase());
    let catalog =
        CATALOG.iter().map(|e| CatalogItem { id: e.id, name: e.name, kind: e.kind, names: e.names.iter().chain(e.exact).copied().collect() }).collect();
    SoftwareView { products, suggestions, catalog }
}

/// The risks of the software a project uses: vulnerabilities of its version, the end of its support, and newer
/// releases of its line. An empty `folder_id` asks for the software that is not connected to a project.
pub fn risks(s: &State, folder_id: &str, add: &mut AddRisk) {
    let runtimes = s.folders.iter().find(|f| f.id == folder_id).map(|f| f.scan.threats.runtimes.as_slice()).unwrap_or_default();
    for p in s.products.iter().filter(|p| p.folder_id == folder_id) {
        let version = version_of(s, p);
        if version.is_empty() {
            continue;
        }
        let place = vec![];
        if let Some(check) = check_of(s, p) {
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
        // The project's own files name the same release: `eol::risks` reports it, with the place.
        let in_files = |r: &Runtime| r.product == product && eol::cycle_of(&s.cycles[product], &r.version).is_some_and(|x| x.cycle == c.cycle);
        if runtimes.iter().any(in_files) && eol::support(c).is_some() {
            continue;
        }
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
        TrackInput { folder_id: "/w/shop".into(), catalog: catalog.into(), name: name.into(), ..Default::default() }
    }

    fn folder(id: &str, uses: &[&str]) -> Folder {
        let mut f = Folder { id: id.into(), name: id.trim_start_matches("/w/").into(), ..Default::default() };
        f.scan.threats.products = uses.iter().map(|id| ProductUse { id: id.to_string(), path: "Dockerfile".into() }).collect();
        f
    }

    fn state() -> State {
        State { folders: vec![folder("/w/shop", &[]), folder("/w/api", &[])], ..Default::default() }
    }

    /// Software as it was tracked before projects had their own.
    fn unconnected(id: &str, version: &str) -> Product {
        Product { id: id.into(), name: id.into(), version: version.into(), ..Default::default() }
    }

    #[test]
    fn tracks_catalog_and_own_products_with_their_vendor_feed() {
        let mut s = state();
        let (id, source) = track(&mut s, input("docker-desktop", ""), 5).unwrap();
        assert_eq!(id, "docker-desktop");
        let source = source.unwrap();
        assert_eq!((source.product.as_deref(), source.name.as_str()), (Some("docker-desktop"), "Docker Desktop security"));
        assert_eq!(s.sources.len(), 1);
        assert_eq!(track(&mut s, input("docker-desktop", ""), 6).unwrap_err(), "Docker Desktop is already tracked in shop");
        let own = TrackInput { names: vec!["acme gateway".into(), " ".into()], ..input("", "  Acme VPN ") };
        let (id, source) = track(&mut s, own, 7).unwrap();
        assert_eq!((id.as_str(), source.is_none()), ("custom:acme-vpn", true));
        assert_eq!((s.products[1].name.as_str(), s.products[1].names.clone()), ("Acme VPN", vec!["acme gateway".to_string()]));
        assert!(track(&mut s, input("", "x"), 8).is_err());
        assert!(track(&mut s, input("nope", ""), 8).is_err());
        assert!(track(&mut s, TrackInput { folder_id: "/w/gone".into(), ..input("docker", "") }, 8).unwrap_err().contains("Choose the project"));
        // A feed that is already a source is not added twice.
        s.sources.push(Source {
            id: "rss:k".into(),
            target: "https://kubernetes.io/docs/reference/issues-security/official-cve-feed/feed.xml".into(),
            ..Default::default()
        });
        assert!(track(&mut s, input("kubernetes", ""), 9).unwrap().1.is_none());
    }

    #[test]
    fn each_project_has_its_own_version_and_the_feed_stays_while_one_tracks_it() {
        let mut s = state();
        let (_, source) = track(&mut s, TrackInput { version: "1.0".into(), ..input("tailscale", "") }, 1).unwrap();
        track(&mut s, TrackInput { folder_id: "/w/api".into(), version: "2.0".into(), ..input("tailscale", "") }, 1).unwrap();
        update(&mut s, "/w/api", "tailscale", " 2.1 ").unwrap();
        assert_eq!(s.products.iter().map(|p| p.version.as_str()).collect::<Vec<_>>(), ["1.0", "2.1"]);
        s.news.push(NewsItem { id: "n".into(), source_id: source.unwrap().id, ..Default::default() });
        untrack(&mut s, "/w/shop", "tailscale");
        assert_eq!((s.products.len(), s.sources.len(), s.news.len()), (1, 1, 1));
        forget_project(&mut s, "/w/api");
        assert!(s.products.is_empty() && s.sources.is_empty() && s.news.is_empty());
        update(&mut s, "/w/api", "tailscale", "1").unwrap_err();
    }

    #[test]
    fn connects_software_to_the_projects_that_use_it_with_what_was_decided() {
        let mut s = state();
        s.folders[0] = folder("/w/shop", &["docker"]);
        s.folders[1] = folder("/w/api", &["docker"]);
        s.products = vec![unconnected("docker", "27.1.1"), unconnected("okta", "")];
        let old = "your-software|risk|software:docker|update";
        s.dismissed.insert(old.into(), Dismissal::default());
        s.notified.insert(old.into());
        s.open = Some([(old.to_string(), SeenItem { folder_id: SOFTWARE.into(), ..Default::default() })].into());
        assert!(s.software_folder().is_some());
        connect_used(&mut s);
        let got: Vec<_> = s.products.iter().map(|p| (p.id.as_str(), p.folder_id.as_str(), p.version.as_str())).collect();
        assert_eq!(got, [("okta", "", ""), ("docker", "/w/shop", "27.1.1"), ("docker", "/w/api", "27.1.1")]);
        let new = "/w/api|risk|software:docker|update";
        assert!(s.dismissed.contains_key(new) && s.notified.contains(new) && !s.dismissed.contains_key(old) && !s.notified.contains(old));
        let open = s.open.as_ref().unwrap();
        assert_eq!((open.len(), open[new].folder_id.as_str()), (2, "/w/api"));
        // The rest waits for the user.
        assert!(connect(&mut s, "okta", &["/w/gone".into()]).is_err());
        assert_eq!(view(&s).products[0].folder_id, "");
        connect(&mut s, "okta", &["/w/api".into()]).unwrap();
        assert!(s.software_folder().is_none());
        assert!(connect(&mut s, "okta", &["/w/api".into()]).is_err());
    }

    #[test]
    fn suggests_what_a_project_uses_and_what_is_tracked_nowhere() {
        let mut s = state();
        s.found = vec![
            FoundProduct { id: "1password".into(), version: "8.10.30".into(), place: "/Applications/1Password.app".into() },
            FoundProduct { id: "docker".into(), version: "27.1.1".into(), place: "docker".into() },
        ];
        s.folders[0] = folder("/w/shop", &["kubernetes", "docker"]);
        s.folders[1] = folder("/w/api", &["docker"]);
        track(&mut s, input("docker", ""), 1).unwrap();
        ignore(&mut s, "kubernetes");
        let v = view(&s);
        let got: Vec<_> = v.suggestions.iter().map(|x| (x.id.as_str(), x.version.as_str(), x.place.is_empty(), x.projects.clone())).collect();
        assert_eq!(got, [("1password", "8.10.30", false, vec![]), ("docker", "27.1.1", true, vec!["/w/api".to_string()])]);
        let docker = &v.products[0];
        assert_eq!((docker.version.as_str(), docker.found_at.as_str(), docker.projects.len()), ("27.1.1", "docker", 2));
        assert_eq!(docker.covers, ["news", "support"]);
        assert_eq!(v.catalog.len(), CATALOG.len());
        // Tracking a set-aside product brings it back.
        track(&mut s, input("kubernetes", ""), 2).unwrap();
        assert!(!s.ignored_products.contains("kubernetes"));
    }

    #[test]
    fn reports_vulnerabilities_end_of_support_and_newer_releases() {
        let mut s = state();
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
        s.product_checks.insert("1password@8.10.30".into(), ProductCheck { version: "8.10.30".into(), vulns: vec![vuln], ..Default::default() });
        s.kev.insert("CVE-2026-1".into(), Kev::default());
        let mut got = vec![];
        risks(&s, "/w/shop", &mut |kind, id, sev, title, detail, advice, _, _| got.push((kind, id, sev, title, detail, advice)));
        risks(&s, "/w/api", &mut |_, id, _, _, _, _, _, _| panic!("{id} belongs to the other project"));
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
        update(&mut s, "/w/shop", "1password", "8.10.36").unwrap();
        assert!(cve_products(&s, "CVE-2026-1").is_empty());
        let v = view(&s);
        assert_eq!(v.products[0].support.as_deref(), Some("Support for 1.28 ended some time ago"));
        assert_eq!(v.products[2].latest.as_deref(), Some("27.1.2"));
        // The project's files name the same Kubernetes release, so only they report it.
        s.folders[0].scan.threats.runtimes = vec![Runtime { product: "kubernetes".into(), version: "1.28".into(), ..Default::default() }];
        let mut kinds = vec![];
        risks(&s, "/w/shop", &mut |kind, _, _, _, _, _, _, _| kinds.push(kind));
        assert!(!kinds.contains(&"eol"));
    }
}
