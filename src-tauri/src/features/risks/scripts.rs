//! Install scripts: npm packages that run code while they are installed, from the lockfile or the installed copy.
use crate::features::projects::flagged_in_text;
use crate::shared::findings::{AddRisk, Place};
use crate::shared::model::*;
use crate::shared::naming::registry_url;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

/// npm packages that run code while they are installed, from the lockfile or the installed copy.
pub fn find(root: &Path, packages: &[Installed]) -> Vec<Script> {
    let mut by_lock: BTreeMap<&str, Vec<&Installed>> = BTreeMap::new();
    for p in packages.iter().filter(|p| p.ecosystem == "npm") {
        by_lock.entry(&p.lockfile).or_default().push(p);
    }
    let mut out = vec![];
    for (lock, list) in by_lock {
        let dir = root.join(lock).parent().unwrap_or(root).to_path_buf();
        let flagged = flagged_in_lockfile(&root.join(lock));
        let store = pnpm_store(&dir);
        for p in list {
            let id = format!("{}@{}", p.name, p.version);
            let installed = store.get(&id).map(|d| d.join(&p.name)).unwrap_or_else(|| dir.join("node_modules").join(&p.name));
            let command = script_of(&installed, &p.version);
            if command.is_some() || flagged.contains(&id) {
                out.push(Script { name: p.name.clone(), version: p.version.clone(), command: command.unwrap_or_default(), lockfile: lock.into() });
            }
        }
    }
    out
}

/// Packages an npm lockfile marks as running a script on install.
fn flagged_in_lockfile(lock: &Path) -> HashSet<String> {
    if !matches!(lock.file_name().and_then(|n| n.to_str()), Some("package-lock.json" | "npm-shrinkwrap.json")) {
        return HashSet::new();
    }
    flagged_in_text(&std::fs::read_to_string(lock).unwrap_or_default())
}

/// `name@version` -> folder that holds it in pnpm's virtual store
fn pnpm_store(dir: &Path) -> HashMap<String, PathBuf> {
    let store = dir.join("node_modules/.pnpm");
    std::fs::read_dir(store)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let at = name.get(1..)?.find('@')? + 1;
            let version = name[at + 1..].split(['_', '(']).next()?;
            Some((format!("{}@{version}", name[..at].replace('+', "/")), e.path().join("node_modules")))
        })
        .collect()
}

/// The install command of the copy installed in `dir`, if it is the version in the lockfile.
fn script_of(dir: &Path, version: &str) -> Option<String> {
    let v: Value = serde_json::from_slice(&std::fs::read(dir.join("package.json")).ok()?).ok()?;
    if v["version"] != version {
        return None;
    }
    let scripts = &v["scripts"];
    ["preinstall", "install", "postinstall"]
        .iter()
        .find_map(|s| scripts[*s].as_str().filter(|c| !c.is_empty()))
        .map(|c| c.chars().take(160).collect())
        .or_else(|| dir.join("binding.gyp").exists().then(|| "node-gyp rebuild".into()))
}
/// One note per package version that runs a script on install.
pub fn risks(f: &Folder, add: &mut AddRisk) {
    let mut by_script: BTreeMap<(&str, &str), Vec<&Script>> = BTreeMap::new();
    for x in &f.scan.threats.scripts {
        by_script.entry((&x.name, &x.version)).or_default().push(x);
    }
    for ((name, version), uses) in by_script {
        let pnpm = uses.iter().all(|u| u.lockfile.ends_with("pnpm-lock.yaml"));
        let command = uses.iter().map(|u| u.command.as_str()).find(|c| !c.is_empty()).unwrap_or_default();
        add(
            "script",
            format!("{name}@{version}"),
            "note",
            format!("{name} {version} runs a script on install"),
            format!(
                "{}{}",
                if command.is_empty() { "The lockfile marks this package as having an install script.".into() } else { format!("It runs: {command}") },
                if pnpm { " pnpm 10 and later only run it if you allowed it." } else { "" }
            ),
            "Common for packages with native code. If you don't recognise it, find out why it needs this, or install with --ignore-scripts.".into(),
            uses.iter().map(|u| Place { path: u.lockfile.clone(), line: 0 }).collect(),
            registry_url("npm", name, version),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_install_scripts_in_lockfiles_and_installed_copies() {
        let dir = tempfile::tempdir().unwrap();
        let r = dir.path();
        let put = |p: &str, t: &str| {
            std::fs::create_dir_all(r.join(p).parent().unwrap()).unwrap();
            std::fs::write(r.join(p), t).unwrap();
        };
        put("package-lock.json", r#"{"packages": {"node_modules/esbuild": {"version": "0.20.0", "hasInstallScript": true}}}"#);
        put("node_modules/sharp/package.json", r#"{"version":"0.33.0","scripts":{"install":"node install.js"}}"#);
        put("node_modules/old/package.json", r#"{"version":"9.9.9","scripts":{"install":"x"}}"#);
        let p = |name: &str, version: &str| Installed {
            ecosystem: "npm".into(),
            name: name.into(),
            version: version.into(),
            lockfile: "package-lock.json".into(),
            ..Default::default()
        };
        let found = find(r, &[p("esbuild", "0.20.0"), p("sharp", "0.33.0"), p("old", "1.0.0")]);
        let got: Vec<_> = found.iter().map(|s| (s.name.as_str(), s.command.as_str())).collect();
        assert_eq!(got, [("esbuild", ""), ("sharp", "node install.js")]);

        let mut f = Folder::default();
        f.scan.threats.scripts = found;
        let mut titles = vec![];
        risks(&f, &mut |_, _, severity, title, detail, _, _, _| titles.push((severity, title, detail)));
        assert_eq!(
            titles[0],
            ("note", "esbuild 0.20.0 runs a script on install".to_string(), "The lockfile marks this package as having an install script.".to_string())
        );
        assert_eq!(titles[1].2, "It runs: node install.js");
    }
}
