//! Risks beyond known vulnerabilities. This feature reads each folder once and hands every file to the features
//! that look for something in it, then collects their risks into one list.
//!
//! Its own checks are unpinned GitHub Actions, unsafe workflow patterns, very new releases and install scripts; secrets, risky code, end of
//! life, this computer, past exposure, infrastructure files, endpoints, repository settings and package health come
//! from their features.
mod cooldown;
mod fresh;
mod pipeline;
mod scripts;
mod workflows;

pub use workflows::{as_packages, is_commit};

use crate::features::{code, containers, endpoints, eol, github, health, history, infra, machine, maintainers, projects, secrets, software};
use crate::shared::findings::{Place, Risk, rank};
use crate::shared::model::*;
use crate::shared::paths::{is_skipped, relative};
use crate::shared::triage;
use ignore::WalkBuilder;
use regex::Regex;
use std::path::Path;
use std::sync::LazyLock;

const MAX_FILE: u64 = 1_000_000;
/// Hidden folders worth reading. Others hold caches and tool state.
const HIDDEN_DIRS: &[&str] = &[".github", ".circleci", ".gitlab", ".devcontainer", ".docker", ".vscode", ".cursor", ".husky", ".config"];

/// Scans a folder: its lockfiles and imports, what `inspect` finds, and the GitHub Actions it runs as packages.
pub fn scan_folder(root: &Path) -> Result<Scan, String> {
    let mut out = projects::scan(root)?;
    out.threats = inspect(root, &out.packages);
    out.threats.cooldown = cooldown::find(root, &out.lockfiles);
    out.packages.extend(as_packages(&out.threats));
    Ok(out)
}

/// Reads every file of a folder that git does not ignore and collects what the features look for: secrets, risky
/// code, MCP servers, workflows, images, runtime versions and install scripts. Nothing leaves the computer.
pub fn inspect(root: &Path, packages: &[Installed]) -> Threats {
    let mut out = Threats { owner: owner(root), repo: repo(root), ..Default::default() };
    let walker = WalkBuilder::new(root)
        .parents(false)
        .hidden(false)
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            e.depth() == 0 || !e.file_type().is_some_and(|t| t.is_dir()) || (!is_skipped(&name) && (!name.starts_with('.') || HIDDEN_DIRS.contains(&&*name)))
        })
        .build();
    for entry in walker.flatten().filter(|e| e.file_type().is_some_and(|t| t.is_file())) {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_unreadable(&name) || entry.metadata().is_ok_and(|m| m.len() > MAX_FILE) {
            continue;
        }
        // Outside git nothing says whether an .env file would be shared, so leave it alone.
        if is_env(&name) && !in_git(root, path) {
            continue;
        }
        let Some(text) = std::fs::read(path).ok().filter(|b| !b.iter().take(1024).any(|c| *c == 0)).and_then(|b| String::from_utf8(b).ok()) else {
            continue;
        };
        let rel = relative(root, path);
        secrets::find(&text, &rel, &mut out.secrets);
        code::scan_file(&text, &rel, &mut out.code);
        if machine::is_mcp_config(&rel) {
            out.mcp.extend(machine::mcp_servers(&text, &rel));
        } else if workflows::is_workflow(&rel) {
            workflows::read(&text, &rel, &mut out);
            pipeline::find(&text, &rel, &mut out.pipeline);
        } else if containers::is_dockerfile(&name) {
            containers::dockerfile(&text, &rel, &mut out.images);
        } else if containers::is_compose(&name) {
            containers::compose(&text, &rel, &mut out.images);
        } else {
            eol::read(&name, &text, &rel, &mut out.runtimes);
        }
        infra::read(&name, &text, &rel, containers::is_dockerfile(&name), containers::is_compose(&name), &mut out);
        software::detect_file(&name, &rel, &text, &mut out.products);
    }
    for i in &out.images {
        out.runtimes.extend(containers::runtimes(i));
    }
    software::detect_images(&out.images, &mut out.products);
    out.scripts = scripts::find(root, packages);
    out
}

/// Whether a change to this file should rescan its folder: workflows, MCP configurations, container and runtime files.
pub fn is_watched(path: &Path) -> bool {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    workflows::is_workflow(&path.to_string_lossy())
        || machine::is_mcp_config(&path.to_string_lossy())
        || containers::is_dockerfile(&name)
        || containers::is_compose(&name)
        || infra::is_watched(&name)
        || matches!(&*name, ".nvmrc" | ".node-version" | ".python-version" | ".ruby-version" | ".tool-versions")
}

/// Files that are lockfiles, generated or binary-like, which no feature reads.
fn is_unreadable(name: &str) -> bool {
    projects::ecosystem(name).is_some_and(|_| !name.starts_with("requirements"))
        || [
            ".min.js", ".min.css", ".map", ".svg", ".snap", ".lock", ".lockb", ".obj", ".mtl", ".stl", ".gltf", ".geojson", ".csv", ".tsv", ".srt", ".po",
            ".pdb", ".dxf",
        ]
        .iter()
        .any(|e| name.ends_with(e))
}

/// `.env` files with real values, not examples.
fn is_env(name: &str) -> bool {
    (name == ".env" || name.starts_with(".env.")) && !["example", "sample", "template", "dist"].iter().any(|e| name.ends_with(e))
}

/// Whether the file is inside a git repository, where a `.gitignore` says what is shared.
fn in_git(root: &Path, path: &Path) -> bool {
    path.ancestors().skip(1).take_while(|d| d.starts_with(root)).any(|d| d.join(".git").exists()) || root.ancestors().any(|d| d.join(".git").exists())
}

/// Account in the git remote, whose own actions need no pinning advice.
fn owner(root: &Path) -> String {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^\s*url\s*=.*?[:/]([\w.-]+)/[\w.-]+?/?\s*$").unwrap());
    let config = std::fs::read_to_string(root.join(".git/config")).unwrap_or_default();
    RE.captures(&config).map(|c| c[1].to_lowercase()).unwrap_or_default()
}

/// `owner/name` of the folder's origin when it is on github.com, else empty.
fn repo(root: &Path) -> String {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?s)\[remote "origin"\][^\[]*?\burl\s*=\s*(\S+)"#).unwrap());
    let config = std::fs::read_to_string(root.join(".git/config")).unwrap_or_default();
    let url = RE.captures(&config).map(|c| c[1].to_string()).unwrap_or_default();
    // An address may hold a sign-in before the host.
    let url =
        url.strip_prefix("ssh://git@").or_else(|| url.split_once("://").map(|(_, r)| r.rsplit_once('@').map_or(r, |(_, h)| h))).unwrap_or(&url).to_string();
    if url.starts_with("github.com/") || url.starts_with("git@github.com:") { github::repo_name(&url).unwrap_or_default() } else { String::new() }
}

/// Every risk of every project and of this computer, dismissed ones last, then the most severe first.
pub fn risks(s: &State) -> Vec<Risk> {
    let mut out = vec![];
    let machine = s.machine_folder();
    let software = s.software_folder();
    let today = now();
    for f in s.folders.iter().chain(machine.as_ref()).chain(software.as_ref()) {
        let mut add =
            |kind: &'static str, id: String, severity: &'static str, title: String, detail: String, advice: String, places: Vec<Place>, url: String| {
                let id = format!("{kind}:{id}");
                let key = format!("{}|risk|{id}", f.id);
                let v = triage::judge(s.dismissed.get(&key), today, None);
                let (dismissed, review, reopened) = (v.dismissed, v.review, v.reopened);
                out.push(Risk {
                    key,
                    id,
                    folder_id: f.id.clone(),
                    kind,
                    severity,
                    title,
                    detail,
                    advice,
                    places,
                    url,
                    dismissed,
                    review,
                    reopened,
                    fixable: kind == "action",
                });
            };
        if f.id == MACHINE {
            machine::risks(&s.machine, &s.listings, today, &mut add);
        }
        software::risks(s, if f.id == SOFTWARE { "" } else { &f.id }, &mut add);
        for m in &f.scan.threats.mcp {
            machine::mcp_risks(m, false, &mut add);
        }
        history::exposure_risks(s, f, &mut add);
        health::risks(s, f, &mut add);
        maintainers::risks(s, f, today, &mut add);
        code::risks(s, f, &mut add);
        secrets::risks(f, &mut add);
        secrets::past_risks(s, f, &mut add);
        infra::risks(f, &mut add);
        endpoints::risks(s, f, today, &mut add);
        github::settings_risks(s, f, &mut add);
        cooldown::risks(f, &mut add);
        workflows::risks(f, &mut add);
        pipeline::risks(f, &mut add);
        fresh::risks(s, f, today, &mut add);
        eol::risks(s, f, &mut add);
        scripts::risks(f, &mut add);
    }
    // Between equally severe risks, those of the projects that matter most come first.
    let order = |r: &Risk| (r.dismissed.is_some(), rank(r.severity), s.importance(&r.folder_id), r.kind);
    out.sort_by(|a, b| order(a).cmp(&order(b)).then_with(|| a.title.cmp(&b.title)));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    /// Put together at run time, so that this file does not trip secret scanners itself.
    fn fake(prefix: &str, n: usize) -> String {
        let pool: Vec<char> = "q7Zk2Wm9Xb4Tn8Rv3Lc6Yd5Hf1Gj0PsAeUo".chars().collect();
        prefix.to_string() + &(0..n).map(|i| pool[(i * 8 + 3) % pool.len()]).collect::<String>()
    }

    #[test]
    fn reports_this_computer_and_past_exposures() {
        let ext = |id: &str, age: i64| Extension {
            id: id.into(),
            version: "1.0.0".into(),
            editor: "Cursor".into(),
            path: format!("~/.cursor/extensions/{id}"),
            installed: now() - age,
        };
        let machine = Machine {
            scanned: 1,
            credentials: vec![Credential { kind: "npm token".into(), severity: "high".into(), path: "~/.npmrc".into(), line: 2 }],
            extensions: vec![ext("acme.tool", 3600), ext("old.one", 30 * 86_400)],
            mcp: vec![McpServer {
                name: "fs".into(),
                path: "~/.cursor/mcp.json".into(),
                launcher: "npx".into(),
                package: "@x/fs".into(),
                secrets: vec!["GitHub token".into()],
                ..Default::default()
            }],
            ..Default::default()
        };
        let mut s = State { machine, ..Default::default() };
        let remote = McpServer {
            name: "remote".into(),
            path: ".mcp.json".into(),
            url: "http://mcp.example.com".into(),
            secrets: vec!["x".into()],
            ..Default::default()
        };
        let threats = Threats { mcp: vec![remote], ..Default::default() };
        s.folders.push(Folder { id: "f".into(), scan: Scan { threats, ..Default::default() }, ..Default::default() });
        let span = Span { version: "1.0.0".into(), lockfile: "package-lock.json".into(), from: 100, until: 200, script: true };
        s.history.insert("f".into(), History { spans: [("npm|evil".to_string(), vec![span])].into(), ..Default::default() });
        let package = AdvisoryPackage { ecosystem: "npm".into(), name: "evil".into(), range: ">= 0".into(), fixed: None };
        s.advisories.push(Advisory { id: "GHSA-m".into(), kind: "malware".into(), url: "u".into(), packages: vec![package], ..Default::default() });

        let found = risks(&s);
        let short: Vec<_> = found.iter().map(|x| (x.folder_id.as_str(), x.kind, x.severity)).collect();
        assert_eq!(
            short,
            [
                ("f", "exposure", "critical"),
                (MACHINE, "credential", "high"),
                (MACHINE, "mcp", "moderate"),
                ("f", "mcp", "moderate"),
                (MACHINE, "extension", "low"),
                (MACHINE, "mcp", "low"),
            ]
        );
        assert!(found[0].detail.contains("runs a script when it is installed"));
        assert_eq!(found[0].title, "evil 1.0.0 was in package-lock.json earlier");

        // A dismissal ends at its review date.
        s.dismissed.insert(found[0].key.clone(), triage::dismissal("accepted", "Accepted risk", 1, now() - 2 * 86_400, None));
        let again = risks(&s);
        assert_eq!((again[0].dismissed.as_deref(), again[0].reopened.is_some()), (None, true));

        s.settings.machine = false;
        assert!(risks(&s).iter().all(|r| r.folder_id == "f"));
    }

    #[test]
    fn reads_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        let r = dir.path();
        let put = |p: &str, t: &str| {
            std::fs::create_dir_all(r.join(p).parent().unwrap()).unwrap();
            std::fs::write(r.join(p), t).unwrap();
        };
        let token = fake("npm_", 36);
        put(".git/config", "[remote \"origin\"]\n\turl = git@github.com:Acme/shop.git\n");
        put(".gitignore", ".env.local\n");
        put(".env", &format!("T={token}"));
        put(".env.local", &format!("T={}", fake("npm_", 35) + "z"));
        put("node_modules/x/index.js", &token);
        put(".github/workflows/ci.yml", "- uses: acme/own@main\n- uses: other/thing@main\n");
        put(".github/workflows/greet.yml", "on: issues\npermissions: {}\njobs:\n  a:\n    steps:\n      - run: echo ${{ github.event.issue.title }}\n");
        put("node_modules/.pnpm/@s+a@1.0.0_peer/node_modules/@s/a/package.json", r#"{"version":"1.0.0","scripts":{"postinstall":"node x.js"}}"#);
        let pkg = Installed {
            ecosystem: "npm".into(),
            name: "@s/a".into(),
            version: "1.0.0".into(),
            direct: true,
            dev: false,
            lockfile: "pnpm-lock.yaml".into(),
            via: vec![],
        };
        let t = inspect(r, &[pkg]);
        assert_eq!((t.owner.as_str(), t.repo.as_str()), ("acme", "Acme/shop"));
        assert_eq!(t.secrets.iter().map(|s| s.path.as_str()).collect::<Vec<_>>(), [".env"]);
        assert_eq!(t.scripts[0].command, "node x.js");
        let package = Installed {
            ecosystem: "npm".into(),
            name: "@s/a".into(),
            version: "1.0.0".into(),
            direct: true,
            dev: false,
            lockfile: "pnpm-lock.yaml".into(),
            via: vec![],
        };
        let old = Installed { name: "old".into(), ..package.clone() };
        let releases = HashMap::from([("npm|@s/a|1.0.0".to_string(), now() - 2 * 86_400), ("npm|old|1.0.0".to_string(), now() - 9 * 86_400)]);
        let state = State {
            releases,
            folders: vec![Folder { id: "f".into(), scan: Scan { threats: t, packages: vec![package, old], ..Default::default() }, ..Default::default() }],
            ..Default::default()
        };
        let kinds: Vec<_> = risks(&state).iter().map(|r| (r.kind, r.severity)).collect();
        assert_eq!(kinds, [("secret", "critical"), ("pipeline", "high"), ("release", "high"), ("action", "moderate"), ("script", "note")]);
    }

    #[test]
    fn scans_a_folder_with_its_actions_as_packages() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".github/workflows")).unwrap();
        std::fs::write(dir.path().join(".github/workflows/ci.yml"), "- uses: actions/checkout@v4\n").unwrap();
        let scan = scan_folder(dir.path()).unwrap();
        assert_eq!(scan.packages.iter().map(|p| (p.ecosystem.as_str(), p.name.as_str())).collect::<Vec<_>>(), [("GitHub Actions", "actions/checkout")]);
        assert!(is_watched(Path::new("/p/.github/workflows/ci.yml")) && is_watched(Path::new("/p/.nvmrc")) && !is_watched(Path::new("/p/src/a.ts")));
        assert!(scan_folder(&dir.path().join("missing")).is_err());
    }
}
