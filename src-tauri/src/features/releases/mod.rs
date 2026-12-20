//! Finds out when installed versions were released. Only the registry a package comes from is asked,
//! for each version once. Packages from private registries are left out.
use crate::shared::http::{Res, explain, get_json};
use crate::shared::model::{now, pkg_key};
use futures::{StreamExt, stream};
use reqwest::{Client, StatusCode};
use std::collections::{HashMap, HashSet};
use std::path::Path;

/// Download dates can be newer than the release, because registries rewrite files. Older ones are
/// certain to be old; newer ones are confirmed with the registry's own record.
const RECENT: i64 = 30 * 86_400;
const MAX_PER_RUN: usize = 4000;
const MAX_CONFIRM: usize = 200;
/// The registry doesn't know this version.
const UNKNOWN: i64 = 1;

/// (ecosystem, name, version) of one installed package.
pub type Package = (String, String, String);

/// Versions whose release date is unknown, from registries that publish one. Private packages are left out, so their
/// names never leave the computer.
pub fn wanted(packages: &[Package], known: &HashMap<String, i64>, private: &Private) -> Vec<Package> {
    packages
        .iter()
        .filter(|(eco, name, v)| {
            matches!(eco.as_str(), "npm" | "PyPI" | "crates.io")
                && !known.contains_key(&pkg_key(eco, name, v))
                && !private.contains(eco, name)
                && is_plain(name)
                && is_plain(v)
        })
        .take(MAX_PER_RUN)
        .cloned()
        .collect()
}

/// Names and versions go into a URL, so leave out anything that could change its path.
fn is_plain(s: &str) -> bool {
    !s.contains("..") && s.chars().all(|c| c.is_alphanumeric() || "@/-_.+".contains(c))
}

/// Registry settings from `.npmrc` files. Nothing but the registry addresses is kept.
#[derive(Default)]
pub struct Private {
    all_npm: bool,
    scopes: HashSet<String>,
}

impl Private {
    /// Reads the private scopes and registries from the `.npmrc` files of the projects and of the home folder.
    pub fn read<'a>(folders: impl Iterator<Item = &'a Path>) -> Self {
        let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(std::path::PathBuf::from);
        let mut out = Self::default();
        for dir in folders.map(Path::to_path_buf).chain(home) {
            out.add(&std::fs::read_to_string(dir.join(".npmrc")).unwrap_or_default());
        }
        out
    }

    fn add(&mut self, npmrc: &str) {
        for line in npmrc.lines() {
            let Some((k, v)) = line.split_once('=') else {
                continue;
            };
            let (k, v) = (k.trim(), v.trim().trim_matches('"'));
            if v.contains("://registry.npmjs.org") {
                continue;
            }
            if k == "registry" {
                self.all_npm = true;
            } else if let Some(scope) = k.strip_suffix(":registry") {
                self.scopes.insert(scope.to_string());
            }
        }
    }

    /// Whether the package comes from a private registry.
    pub fn contains(&self, ecosystem: &str, name: &str) -> bool {
        ecosystem == "npm" && (self.all_npm || name.split_once('/').is_some_and(|(scope, _)| self.scopes.contains(scope)))
    }
}

/// Returns the dates found and the number of lookups that failed and are worth another try.
pub async fn lookup(c: &Client, packages: Vec<Package>) -> (HashMap<String, i64>, usize) {
    let mut out = HashMap::new();
    let mut failed = 0;
    let mut confirm: Vec<Package> = vec![];
    let quick: Vec<(Package, Res<i64>)> = stream::iter(packages)
        .map(|p| async move {
            let r = match p.0.as_str() {
                "PyPI" => pypi(c, &p.1, &p.2).await,
                _ => download_date(c, &p).await,
            };
            (p, r)
        })
        .buffer_unordered(24)
        .collect()
        .await;
    for (p, r) in quick {
        match r {
            Ok(at) if p.0 != "PyPI" && at > now() - RECENT => confirm.push(p),
            Ok(at) => {
                out.insert(pkg_key(&p.0, &p.1, &p.2), at);
            }
            Err(_) => failed += 1,
        }
    }

    failed += confirm.len().saturating_sub(MAX_CONFIRM);
    confirm.truncate(MAX_CONFIRM);
    let (npm, crates): (Vec<_>, Vec<_>) = confirm.into_iter().partition(|p| p.0 == "npm");
    let mut by_name: HashMap<String, Vec<Package>> = HashMap::new();
    for p in npm {
        by_name.entry(p.1.clone()).or_default().push(p);
    }
    let records: Vec<(Vec<Package>, Res<serde_json::Value>)> = stream::iter(by_name)
        .map(|(name, list)| async move { (list, get_json(c.get(format!("https://registry.npmjs.org/{}", name.replace('/', "%2f")))).await) })
        .buffer_unordered(4)
        .collect()
        .await;
    for (list, record) in records {
        let Ok(record) = record else {
            failed += list.len();
            continue;
        };
        for p in list {
            let at = record["time"][&p.2].as_str().and_then(parse).unwrap_or(UNKNOWN);
            out.insert(pkg_key(&p.0, &p.1, &p.2), at);
        }
    }
    for p in crates {
        // crates.io asks for at most one request per second.
        match get_json(c.get(format!("https://crates.io/api/v1/crates/{}/{}", p.1, p.2))).await {
            Ok(v) => {
                out.insert(pkg_key(&p.0, &p.1, &p.2), v["version"]["created_at"].as_str().and_then(parse).unwrap_or(UNKNOWN));
            }
            Err(_) => failed += 1,
        }
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    }
    (out, failed)
}

async fn download_date(c: &Client, (eco, name, version): &Package) -> Res<i64> {
    let url = if eco == "npm" {
        let base = name.rsplit('/').next().unwrap_or(name);
        format!("https://registry.npmjs.org/{name}/-/{base}-{version}.tgz")
    } else {
        format!("https://static.crates.io/crates/{name}/{name}-{version}.crate")
    };
    let r = c.head(url).send().await.map_err(explain)?;
    if matches!(r.status(), StatusCode::NOT_FOUND | StatusCode::FORBIDDEN) {
        return Ok(UNKNOWN);
    }
    let r = r.error_for_status().map_err(explain)?;
    let date = r.headers().get("last-modified").and_then(|h| h.to_str().ok()).ok_or("sent no date")?;
    chrono::DateTime::parse_from_rfc2822(date).map(|d| d.timestamp()).map_err(|e| e.to_string())
}

async fn pypi(c: &Client, name: &str, version: &str) -> Res<i64> {
    let r = c.get(format!("https://pypi.org/pypi/{name}/{version}/json")).send().await.map_err(explain)?;
    if r.status() == StatusCode::NOT_FOUND {
        return Ok(UNKNOWN);
    }
    let v: serde_json::Value = r.error_for_status().map_err(explain)?.json().await.map_err(explain)?;
    let first = v["urls"].as_array().into_iter().flatten().filter_map(|u| u["upload_time_iso_8601"].as_str().and_then(parse)).min();
    Ok(first.unwrap_or(UNKNOWN))
}

fn parse(s: &str) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(s).ok().map(|d| d.timestamp())
}

/// Versions whose release date should be looked up now. Forgets dates of versions no longer installed, and looks
/// up nothing when release dates are off.
pub fn due(s: &mut crate::shared::model::State, packages: &[Package]) -> Vec<Package> {
    let installed: HashSet<String> = packages.iter().map(|(e, n, v)| pkg_key(e, n, v)).collect();
    s.releases.retain(|k, _| installed.contains(k));
    if !s.settings.release_dates {
        return vec![];
    }
    let private = Private::read(s.folders.iter().map(|f| Path::new(&f.path)));
    wanted(packages, &s.releases, &private)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_private_packages_out() {
        let mut p = Private::default();
        p.add("@acme:registry=https://npm.acme.dev/\n@open:registry=https://registry.npmjs.org/\n//npm.acme.dev/:_authToken=x");
        let pkg = |e: &str, n: &str| (e.to_string(), n.to_string(), "1.0.0".to_string());
        let known = HashMap::from([(pkg_key("npm", "seen", "1.0.0"), 5)]);
        let list = [pkg("npm", "@acme/ui"), pkg("npm", "@open/x"), pkg("npm", "seen"), pkg("npm", "a/../b"), pkg("Go", "g"), pkg("PyPI", "flask")];
        let names: Vec<_> = wanted(&list, &known, &p).into_iter().map(|p| p.1).collect();
        assert_eq!(names, ["@open/x", "flask"]);
        p.add("registry=https://npm.acme.dev/");
        assert_eq!(wanted(&list, &known, &p).len(), 1);
    }

    #[tokio::test]
    #[ignore = "needs network access"]
    async fn live_release_dates() {
        let p = |e: &str, n: &str, v: &str| (e.to_string(), n.to_string(), v.to_string());
        let list = vec![
            p("npm", "lodash", "4.17.21"),
            p("npm", "@babel/core", "7.26.0"),
            p("crates.io", "serde", "1.0.200"),
            p("PyPI", "requests", "2.31.0"),
            p("npm", "lodash", "999.0.0"),
        ];
        let (dates, failed) = lookup(&crate::shared::http::client(), list).await;
        assert_eq!((dates.len(), failed), (5, 0));
        assert_eq!(dates["npm|lodash|999.0.0"], UNKNOWN);
        assert!(dates.values().all(|d| *d < now() - RECENT), "{dates:?}");
    }

    #[test]
    fn forgets_dates_of_removed_versions() {
        let mut s = crate::shared::model::State::default();
        s.releases.insert("npm|gone|1.0.0".into(), 5);
        s.releases.insert("npm|kept|1.0.0".into(), 5);
        let pkgs = vec![("npm".to_string(), "kept".to_string(), "1.0.0".to_string()), ("npm".to_string(), "new".to_string(), "2.0.0".to_string())];
        assert_eq!(due(&mut s, &pkgs), [pkgs[1].clone()]);
        assert_eq!(s.releases.len(), 1);
        s.settings.release_dates = false;
        assert!(due(&mut s, &pkgs).is_empty());
    }
}
