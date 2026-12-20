//! The inventory: every installed package of every project and of this computer, for the exposure map's detail.
use crate::shared::model::*;
use crate::shared::naming::normal_name;
use serde::Serialize;
use std::collections::HashMap;

/// One installed package, for the exposure map's detail.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPackage {
    pub ecosystem: String,
    pub name: String,
    pub version: String,
    /// Declared by the project itself.
    pub direct: bool,
    /// Only needed to develop or build the project.
    pub dev: bool,
    /// The project's code imports it.
    pub imported: bool,
    /// The shortest chain of packages that pulls it in, from one the project declares down to its parent. Empty for
    /// a direct package, and where the lockfile gives no graph.
    pub via: Vec<String>,
}

/// What one project, or this computer, has installed.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inventory {
    pub folder_id: String,
    pub packages: Vec<InstalledPackage>,
}

/// Every installed package of every project and of this computer, once per version: direct ones first, then by name.
pub fn inventory(s: &State) -> Vec<Inventory> {
    let machine = s.machine_folder();
    s.folders
        .iter()
        .chain(machine.as_ref())
        .map(|f| {
            let mut seen: HashMap<(&str, &str, &str), usize> = HashMap::new();
            let mut packages: Vec<InstalledPackage> = vec![];
            for p in &f.scan.packages {
                let id = (p.ecosystem.as_str(), p.name.as_str(), p.version.as_str());
                if let Some(&i) = seen.get(&id) {
                    packages[i].direct |= p.direct;
                    packages[i].dev &= p.dev;
                    // Keep the shortest chain any lockfile gives.
                    if packages[i].direct {
                        packages[i].via.clear();
                    } else if !p.via.is_empty() && (packages[i].via.is_empty() || p.via.len() < packages[i].via.len()) {
                        packages[i].via = p.via.clone();
                    }
                    continue;
                }
                seen.insert(id, packages.len());
                let imported = f.scan.imports.contains_key(&format!("{}|{}", p.ecosystem, p.name))
                    || f.scan.imports.contains_key(&format!("{}|{}", p.ecosystem, normal_name(&p.ecosystem, &p.name)));
                packages.push(InstalledPackage {
                    ecosystem: p.ecosystem.clone(),
                    name: p.name.clone(),
                    version: p.version.clone(),
                    direct: p.direct,
                    dev: p.dev,
                    imported,
                    via: if p.direct { vec![] } else { p.via.clone() },
                });
            }
            packages.sort_by(|a, b| (!a.direct, a.dev, &a.name, &a.version).cmp(&(!b.direct, b.dev, &b.name, &b.version)));
            Inventory { folder_id: f.id.clone(), packages }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_installed_packages_once_per_version() {
        let p = |name: &str, version: &str, direct: bool, dev: bool| Installed {
            ecosystem: "npm".into(),
            name: name.into(),
            version: version.into(),
            direct,
            dev,
            lockfile: "package-lock.json".into(),
            via: vec![],
        };
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.packages =
            vec![p("qs", "6.0.0", false, true), p("lodash", "4.17.15", false, false), p("qs", "6.0.0", true, false), p("ajv", "8.0.0", false, true)];
        f.scan.imports.insert("npm|lodash".into(), vec![]);
        let s = State { folders: vec![f], ..Default::default() };
        let inv = inventory(&s);
        let got: Vec<(&str, bool, bool, bool)> = inv[0].packages.iter().map(|p| (p.name.as_str(), p.direct, p.dev, p.imported)).collect();
        assert_eq!(got, [("qs", true, false, false), ("lodash", false, false, true), ("ajv", false, true, false)]);
    }

    #[test]
    fn inventory_keeps_the_shortest_chain() {
        let p = |lockfile: &str, direct: bool, via: &[&str]| Installed {
            ecosystem: "npm".into(),
            name: "micromatch".into(),
            version: "4.0.5".into(),
            direct,
            dev: false,
            lockfile: lockfile.into(),
            via: via.iter().map(|s| s.to_string()).collect(),
        };
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.packages = vec![p("a/package-lock.json", false, &["tailwindcss", "fast-glob"]), p("b/package-lock.json", false, &["fast-glob"])];
        let s = State { folders: vec![f.clone()], ..Default::default() };
        assert_eq!(inventory(&s)[0].packages[0].via, ["fast-glob"]);
        // Declared directly anywhere: no chain at all.
        f.scan.packages.push(p("c/package-lock.json", true, &[]));
        let s = State { folders: vec![f], ..Default::default() };
        assert!(inventory(&s)[0].packages[0].via.is_empty());
    }
}
