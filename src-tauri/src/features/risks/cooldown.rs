//! Package managers that install a release the moment it appears. Most malicious releases are found within days, so
//! a minimum age keeps nearly all of them out.
use crate::shared::findings::{AddRisk, Place};
use crate::shared::model::*;
use std::path::Path;

/// (lockfile, package manager, files that can hold the setting, the setting's names, what to write)
type Manager = (&'static str, &'static str, &'static [&'static str], &'static [&'static str], &'static str);

const MANAGERS: &[Manager] = &[
    ("package-lock.json", "npm", &[".npmrc"], &["min-release-age", "before="], "Add min-release-age=7 to .npmrc (in days; needs a recent npm 11)."),
    (
        "pnpm-lock.yaml",
        "pnpm",
        &["pnpm-workspace.yaml", ".npmrc", "package.json"],
        &["minimumReleaseAge", "minimum-release-age"],
        "Add minimumReleaseAge: 10080 to pnpm-workspace.yaml (in minutes; needs pnpm 10.16 or later).",
    ),
    (
        "bun.lock",
        "Bun",
        &["bunfig.toml"],
        &["minimumReleaseAge"],
        "Add minimumReleaseAge = 604800 under [install] in bunfig.toml (in seconds; needs Bun 1.3 or later).",
    ),
    ("uv.lock", "uv", &["pyproject.toml", "uv.toml"], &["exclude-newer"], "Add exclude-newer = \"7 days\" under [tool.uv] in pyproject.toml."),
];

/// Whether a project names a pnpm that waits a day by itself (version 11 and later).
fn waits_by_itself(dir: &Path) -> bool {
    let text = std::fs::read_to_string(dir.join("package.json")).unwrap_or_default();
    let v: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
    let version = v["packageManager"].as_str().and_then(|p| p.strip_prefix("pnpm@")).unwrap_or_default();
    version.split('.').next().and_then(|m| m.parse::<u32>().ok()).is_some_and(|m| m >= 11)
}

/// The package managers of a folder that set no minimum age, next to the lockfile or in a folder above it.
pub fn find(root: &Path, lockfiles: &[Lockfile]) -> Vec<(String, String)> {
    let mut out = vec![];
    for l in lockfiles {
        let path = root.join(&l.path);
        let Some(m) = MANAGERS.iter().find(|m| path.file_name().is_some_and(|n| n == m.0)) else { continue };
        let dirs: Vec<&Path> = path.ancestors().skip(1).take_while(|d| d.starts_with(root)).collect();
        let set = dirs.iter().any(|d| {
            let holds = |file: &&str| {
                std::fs::read_to_string(d.join(file)).is_ok_and(|t| t.lines().any(|l| !l.trim_start().starts_with('#') && m.3.iter().any(|n| l.contains(n))))
            };
            m.2.iter().any(holds) || (m.1 == "pnpm" && waits_by_itself(d))
        });
        if !set {
            out.push((m.1.to_string(), l.path.clone()));
        }
    }
    out
}

/// One note per package manager. It is advice, not a problem, so it never notifies.
pub fn risks(f: &Folder, add: &mut AddRisk) {
    for m in MANAGERS {
        let places: Vec<Place> = f.scan.threats.cooldown.iter().filter(|c| c.0 == m.1).map(|c| Place { path: c.1.clone(), line: 0 }).collect();
        if !places.is_empty() {
            add(
                "cooldown",
                m.1.into(),
                "note",
                format!("{} has no minimum package age set", m.1),
                format!(
                    "The project sets no minimum age for packages. Most malicious releases are taken down within days, so waiting a week keeps nearly all of them out.{} A setting in your home folder is not seen here.",
                    if m.1 == "pnpm" { " pnpm 11 waits one day by itself; the project does not say which pnpm it uses." } else { "" }
                ),
                format!("{} When a security fix can't wait, exclude that package.", m.4),
                places,
                "https://docs.renovatebot.com/key-concepts/minimum-release-age/".into(),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_managers_without_a_minimum_age() {
        let dir = tempfile::tempdir().unwrap();
        let r = dir.path();
        std::fs::create_dir_all(r.join("web")).unwrap();
        let lock = |p: &str| Lockfile { path: p.into(), ecosystem: "npm".into(), package_count: 1, warning: None };
        let locks = [lock("web/package-lock.json"), lock("pnpm-lock.yaml"), lock("Cargo.lock")];
        let pair = |a: &str, b: &str| (a.to_string(), b.to_string());
        assert_eq!(find(r, &locks), [pair("npm", "web/package-lock.json"), pair("pnpm", "pnpm-lock.yaml")]);
        std::fs::write(r.join(".npmrc"), "# min-release-age=1\n").unwrap();
        assert_eq!(find(r, &locks).len(), 2, "a comment sets nothing");
        std::fs::write(r.join(".npmrc"), "min-release-age=7\n").unwrap();
        std::fs::write(r.join("package.json"), r#"{"packageManager":"pnpm@11.2.0"}"#).unwrap();
        assert!(find(r, &locks).is_empty());

        let mut f = Folder::default();
        f.scan.threats.cooldown = vec![pair("npm", "web/package-lock.json")];
        let mut got = vec![];
        risks(&f, &mut |kind, id, severity, _, _, _, _, _| got.push((kind, id, severity)));
        assert_eq!(got, [("cooldown", "npm".to_string(), "note")]);
    }
}
