//! Walks a folder: finds lockfiles, reads them, and records which packages the source code imports.
use crate::lockfiles::{self, py_name};
use crate::model::{Import, Installed, Lockfile, Scan};
use ignore::WalkBuilder;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

const SKIP_DIRS: &[&str] = &[
    "node_modules", "target", "vendor", "dist", "build", "out", "venv", "env", "site-packages", "__pycache__",
    "Pods", "DerivedData", "coverage", "bower_components",
];
const MAX_SOURCE_BYTES: u64 = 1_000_000;

/// Ecosystems whose import statements map reliably to package names.
pub fn traceable(ecosystem: &str) -> bool {
    matches!(ecosystem, "npm" | "PyPI" | "crates.io" | "Go")
}

pub fn is_skipped(name: &str) -> bool {
    SKIP_DIRS.contains(&name)
}

pub fn scan(root: &Path) -> Result<Scan, String> {
    if !root.is_dir() {
        return Err("This folder no longer exists or can't be read".into());
    }
    let (mut locks, mut manifests, mut sources) = (vec![], vec![], vec![]);
    let walker = WalkBuilder::new(root)
        .parents(false)
        .filter_entry(|e| {
            e.depth() == 0
                || !e.file_type().is_some_and(|t| t.is_dir())
                || !is_skipped(&e.file_name().to_string_lossy())
        })
        .build();
    for entry in walker.flatten().filter(|e| e.file_type().is_some_and(|t| t.is_file())) {
        let name = entry.file_name().to_string_lossy().into_owned();
        let path = entry.path().to_path_buf();
        if let Some(eco) = lockfiles::ecosystem(&name) {
            locks.push((path, eco));
        } else if let Some(eco) = lockfiles::manifest_ecosystem(&name) {
            manifests.push((path, eco));
        } else if let Some(lang) = language(&path)
            && entry.metadata().is_ok_and(|m| m.len() <= MAX_SOURCE_BYTES)
        {
            sources.push((path, lang));
        }
    }
    locks.sort();
    manifests.sort();

    // Give every manifest to the closest lockfile above it.
    let owner = |manifest: &Path, eco: &str| -> Option<PathBuf> {
        let mut dir = manifest.parent();
        while let Some(d) = dir.filter(|d| d.starts_with(root)) {
            if let Some((lock, _)) = locks.iter().find(|(l, e)| *e == eco && l.parent() == Some(d)) {
                return Some(lock.clone());
            }
            dir = d.parent();
        }
        None
    };
    let mut owned: HashMap<PathBuf, Vec<PathBuf>> = HashMap::new();
    let mut out = Scan::default();
    for (m, eco) in &manifests {
        match owner(m, eco) {
            Some(lock) => owned.entry(lock).or_default().push(m.clone()),
            None if declares_dependencies(m) => out.uncovered.push(relative(root, m)),
            None => {}
        }
    }

    for (path, eco) in &locks {
        let rel = relative(root, path);
        match lockfiles::parse(path, owned.get(path).map_or(&[], Vec::as_slice)) {
            Ok(parsed) => {
                out.lockfiles.push(Lockfile {
                    path: rel.clone(),
                    ecosystem: eco.to_string(),
                    package_count: parsed.packages.len(),
                    warning: parsed.warning,
                });
                out.packages.extend(parsed.packages.into_iter().map(|p| Installed {
                    ecosystem: eco.to_string(),
                    name: p.name,
                    version: p.version,
                    direct: p.direct,
                    dev: p.dev,
                    lockfile: rel.clone(),
                }));
            }
            Err(e) => out.lockfiles.push(Lockfile {
                path: rel,
                ecosystem: eco.to_string(),
                package_count: 0,
                warning: Some(format!("Could not be read: {e}")),
            }),
        }
    }

    let known = Known::new(&out.packages);
    for (path, lang) in &sources {
        let Ok(text) = std::fs::read_to_string(path) else { continue };
        let rel = relative(root, path);
        let test = is_test(&rel);
        for (key, line) in imports(&text, lang, &known) {
            out.imports.entry(key).or_default().push(Import { path: rel.clone(), line, test });
        }
    }
    for list in out.imports.values_mut() {
        list.sort_by(|a, b| (a.test, &a.path).cmp(&(b.test, &b.path)));
    }
    out.threats = crate::threats::find(root, &out.packages);
    out.services = crate::radar::detect(root, &out.packages, &out.lockfiles);
    out.packages.extend(crate::threats::as_packages(&out.threats));
    Ok(out)
}

pub fn relative(root: &Path, p: &Path) -> String {
    p.strip_prefix(root).unwrap_or(p).to_string_lossy().into_owned()
}

/// Avoids warning about manifests that only hold metadata or tool configuration.
fn declares_dependencies(path: &Path) -> bool {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    if name == "libs.versions.toml" {
        return false;
    }
    let text = std::fs::read_to_string(path).unwrap_or_default();
    ["ependencies", "\"require\"", "[packages]", "gem ", "PackageReference"].iter().any(|n| text.contains(n))
}

pub fn is_test(path: &str) -> bool {
    let p = format!("/{}", path.to_lowercase());
    ["/test/", "/tests/", "/__tests__/", "/e2e/", "/spec/", ".test.", ".spec.", "_test.go", "/test_", "/conftest.py"]
        .iter()
        .any(|m| p.contains(m))
}

fn language(path: &Path) -> Option<&'static str> {
    Some(match path.extension()?.to_str()? {
        "js" | "jsx" | "ts" | "tsx" | "mjs" | "cjs" | "mts" | "cts" | "vue" | "svelte" | "astro" => "npm",
        "py" => "PyPI",
        "rs" => "crates.io",
        "go" => "Go",
        _ => return None,
    })
}

/// Import names per ecosystem, mapped back to the package they come from.
struct Known(HashMap<&'static str, HashMap<String, String>>);

impl Known {
    fn new(packages: &[Installed]) -> Self {
        let mut m: HashMap<&'static str, HashMap<String, String>> = HashMap::new();
        for p in packages {
            let (eco, alias) = match p.ecosystem.as_str() {
                "npm" => ("npm", p.name.clone()),
                "PyPI" => ("PyPI", python_module(&p.name).to_string()),
                // Only direct dependencies are in scope in Rust, which avoids matching local modules.
                "crates.io" if p.direct => ("crates.io", p.name.replace('-', "_")),
                "Go" => ("Go", p.name.clone()),
                _ => continue,
            };
            m.entry(eco).or_default().insert(alias, p.name.clone());
        }
        Self(m)
    }
}

/// Distributions whose import name differs from the name on PyPI, normalised with dashes.
fn python_module(dist: &str) -> &str {
    match dist {
        "pyyaml" => "yaml",
        "pillow" => "pil",
        "beautifulsoup4" => "bs4",
        "scikit-learn" => "sklearn",
        "scikit-image" => "skimage",
        "opencv-python" | "opencv-python-headless" => "cv2",
        "python-dateutil" => "dateutil",
        "python-dotenv" => "dotenv",
        "python-jose" => "jose",
        "python-multipart" => "multipart",
        "pyjwt" => "jwt",
        "pycryptodome" => "crypto",
        "pyopenssl" => "openssl",
        "psycopg2-binary" => "psycopg2",
        "mysqlclient" => "mysqldb",
        "djangorestframework" => "rest-framework",
        "protobuf" => "google-protobuf",
        "attrs" => "attr",
        "gitpython" => "git",
        "msgpack-python" => "msgpack",
        other => other,
    }
}

static JS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?:\bfrom|\bimport|\brequire\s*\(|\bimport\s*\()\s*['"]([^'"\s]+)['"]"#).unwrap());
static PY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import\b|import[ \t]+([\w., \t]+))").unwrap());
static GO: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?m)^\s*(?:import\s+)?(?:[\w.]+\s+)?"([\w\-]+\.[^"\s]+)"\s*(?://.*)?$"#).unwrap());
static RS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b([a-z_][a-z0-9_]*)::").unwrap());

/// Each package is reported once per file, at its first import.
fn imports(text: &str, lang: &'static str, known: &Known) -> Vec<(String, usize)> {
    let Some(known) = known.0.get(lang) else { return vec![] };
    let mut seen = HashSet::new();
    let mut out = vec![];
    let mut hit = |name: &String, at: usize| {
        if seen.insert(name.clone()) {
            let line = text[..at].bytes().filter(|b| *b == b'\n').count() + 1;
            out.push((format!("{lang}|{name}"), line));
        }
    };
    let commented = |at: usize, marks: &[&str]| {
        let start = text[..at].rfind('\n').map_or(0, |i| i + 1);
        let before = text[start..at].trim_start();
        marks.iter().any(|m| before.starts_with(m))
    };
    match lang {
        "npm" => {
            for c in JS.captures_iter(text) {
                let m = c.get(1).unwrap();
                let depth = if m.as_str().starts_with('@') { 2 } else { 1 };
                let name = m.as_str().split('/').take(depth).collect::<Vec<_>>().join("/");
                if !commented(m.start(), &["//", "*", "/*"]) && let Some(p) = known.get(&name) {
                    hit(p, m.start());
                }
            }
        }
        "PyPI" => {
            for c in PY.captures_iter(text) {
                let m = c.get(1).or_else(|| c.get(2)).unwrap();
                for module in m.as_str().split(',') {
                    let module = py_name(module.split_whitespace().next().unwrap_or_default());
                    // `google.cloud.storage.blob` belongs to google-cloud-storage: try the longest prefix first.
                    let mut prefix = module.as_str();
                    loop {
                        if let Some(p) = known.get(prefix) {
                            hit(p, m.start());
                            break;
                        }
                        match prefix.rfind('-') {
                            Some(i) => prefix = &prefix[..i],
                            None => break,
                        }
                    }
                }
            }
        }
        "Go" => {
            for c in GO.captures_iter(text) {
                let m = c.get(1).unwrap();
                let mut prefix = m.as_str();
                loop {
                    if let Some(p) = known.get(prefix) {
                        hit(p, m.start());
                        break;
                    }
                    match prefix.rfind('/') {
                        Some(i) => prefix = &prefix[..i],
                        None => break,
                    }
                }
            }
        }
        _ => {
            for c in RS.captures_iter(text) {
                let m = c.get(1).unwrap();
                // `std::time::` is not the `time` crate.
                let nested = text[..m.start()].ends_with("::") && !text[..m.start()].ends_with(" ::");
                if !nested && !commented(m.start(), &["//"]) && let Some(p) = known.get(m.as_str()) {
                    hit(p, m.start());
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn known(eco: &str, names: &[&str]) -> Known {
        Known::new(
            &names
                .iter()
                .map(|n| Installed {
                    ecosystem: eco.into(),
                    name: n.to_string(),
                    version: "1".into(),
                    direct: true,
                    dev: false,
                    lockfile: String::new(),
                })
                .collect::<Vec<_>>(),
        )
    }

    #[test]
    fn finds_imports() {
        let js = "import a from 'lodash/fp'\n// import 'react'\nconst x = require(\"@s/p/sub\")\nimport './react'\nawait import('vue')\nimport {\n  z\n} from 'zod'\n";
        assert_eq!(
            imports(js, "npm", &known("npm", &["lodash", "react", "@s/p", "vue", "zod"])),
            [("npm|lodash".into(), 1), ("npm|@s/p".into(), 3), ("npm|vue".into(), 5), ("npm|zod".into(), 8)]
        );
        let py = "import os, yaml\nfrom google.cloud.storage import Client\n    import PIL.Image as I\n";
        assert_eq!(
            imports(py, "PyPI", &known("PyPI", &["pyyaml", "google-cloud-storage", "pillow"])),
            [("PyPI|pyyaml".into(), 1), ("PyPI|google-cloud-storage".into(), 2), ("PyPI|pillow".into(), 3)]
        );
        let go = "import (\n\t\"fmt\"\n\tx \"github.com/a/b/v2/sub\"\n)\n";
        assert_eq!(imports(go, "Go", &known("Go", &["github.com/a/b/v2"])), [("Go|github.com/a/b/v2".into(), 3)]);
        let rs = "use std::time::Duration;\nuse serde_json::Value;\n// regex::Regex\n";
        assert_eq!(
            imports(rs, "crates.io", &known("crates.io", &["time", "serde-json", "regex"])),
            [("crates.io|serde-json".into(), 2)]
        );
    }

    /// Parses real projects without any network access: `SCAN_DIRS=a:b cargo test real_folders -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_folders() {
        for dir in std::env::var("SCAN_DIRS").unwrap().split(':') {
            let t = std::time::Instant::now();
            let s = scan(Path::new(dir)).unwrap();
            let count = |f: &dyn Fn(&Installed) -> bool| s.packages.iter().filter(|p| f(p)).count();
            println!(
                "{dir}: {} packages, {} direct, {} dev, {} imported, uncovered {:?}, {:?}",
                s.packages.len(),
                count(&|p| p.direct),
                count(&|p| p.dev),
                s.imports.len(),
                s.uncovered,
                t.elapsed()
            );
            for l in &s.lockfiles {
                println!("   {} {} {:?}", l.path, l.package_count, l.warning);
            }
        }
    }
}
