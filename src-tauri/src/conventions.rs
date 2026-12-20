//! Checks the rules of the backend's layout, so that they hold without anyone having to remember them:
//!
//! - `shared` uses neither `features` nor `app`, and features never use `app`.
//! - A feature's parts are private: other code uses only what its `mod.rs` exports.
//! - Features use each other without cycles.
//! - Every file says what it is for, and every public item has a doc comment.
//! - Every file with code has tests.
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

/// Files that need no tests of their own, and why.
const UNTESTED: &[(&str, &str)] = &[
    ("main.rs", "only calls lib::run"),
    ("lib.rs", "only registers plugins and commands; src/shared/api/client.test.ts checks the commands"),
    ("app/commands.rs", "each command only hands over to the engine, which is tested"),
];

fn sources() -> Vec<(String, String)> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut out = vec![];
    let mut dirs = vec![root.clone()];
    while let Some(dir) = dirs.pop() {
        for entry in std::fs::read_dir(&dir).unwrap().flatten() {
            let path: PathBuf = entry.path();
            if path.is_dir() {
                dirs.push(path);
            } else if path.extension().is_some_and(|e| e == "rs") {
                let rel = path.strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/");
                out.push((rel, std::fs::read_to_string(&path).unwrap()));
            }
        }
    }
    out.sort();
    out
}

/// The feature a file belongs to, if any.
fn feature(rel: &str) -> Option<&str> {
    let rest = rel.strip_prefix("features/")?;
    rest.split_once('/').map(|(name, _)| name)
}

/// The features a file uses, by `crate::features::name` or `crate::features::{a, b}`.
fn uses(text: &str) -> BTreeSet<String> {
    let mut out = BTreeSet::new();
    for (i, _) in text.match_indices("crate::features::") {
        let rest = &text[i + "crate::features::".len()..];
        if let Some(list) = rest.strip_prefix('{') {
            let list = &list[..list.find('}').unwrap_or(0)];
            out.extend(list.split(',').map(|n| n.trim().split("::").next().unwrap_or_default().to_string()).filter(|n| !n.is_empty()));
        } else {
            let name: String = rest.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
            out.insert(name);
        }
    }
    out
}

/// Whether a file only declares modules and re-exports them.
fn only_declares(text: &str) -> bool {
    text.lines()
        .map(str::trim)
        .all(|l| l.is_empty() || l.starts_with("//") || l.starts_with("mod ") || l.starts_with("pub mod ") || l.starts_with("pub use ") || l == "#[cfg(test)]")
}

#[test]
fn layers_point_one_way() {
    for (rel, text) in sources() {
        if rel.starts_with("shared/") {
            assert!(!text.contains("crate::features") && !text.contains("crate::app"), "{rel} is shared, so it must not use features or the app");
        }
        if rel.starts_with("features/") {
            assert!(!text.contains("crate::app"), "{rel} is part of a feature, so it must not use the app");
        }
    }
}

#[test]
fn features_keep_their_parts_private() {
    for (rel, text) in sources() {
        if rel.starts_with("features/") && rel.ends_with("/mod.rs") && rel != "features/mod.rs" {
            assert!(!text.lines().any(|l| l.trim_start().starts_with("pub mod ")), "{rel}: declare parts with `mod` and export items with `pub use`");
        }
    }
}

#[test]
fn features_do_not_depend_on_each_other_in_a_circle() {
    let mut graph: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for (rel, text) in sources() {
        if let Some(name) = feature(&rel) {
            let deps = graph.entry(name.to_string()).or_default();
            deps.extend(uses(&text).into_iter().filter(|d| d != name));
        }
    }
    assert!(graph.len() > 10, "the features were not found");
    // Depth-first search; a feature met again while still on the path closes a circle.
    fn visit(n: &str, graph: &BTreeMap<String, BTreeSet<String>>, path: &mut Vec<String>, done: &mut BTreeSet<String>) {
        if done.contains(n) {
            return;
        }
        if let Some(at) = path.iter().position(|p| p == n) {
            panic!("features depend on each other in a circle: {} -> {n}", path[at..].join(" -> "));
        }
        path.push(n.to_string());
        for d in graph.get(n).into_iter().flatten() {
            assert!(graph.contains_key(d), "features/{n} uses a feature that does not exist: {d}");
            visit(d, graph, path, done);
        }
        path.pop();
        done.insert(n.to_string());
    }
    let mut done = BTreeSet::new();
    for n in graph.keys() {
        visit(n, &graph, &mut vec![], &mut done);
    }
}

#[test]
fn every_file_says_what_it_is_for() {
    for (rel, text) in sources() {
        if rel != "main.rs" {
            assert!(text.starts_with("//!"), "{rel} must start with a //! comment that says what it is for");
        }
    }
}

#[test]
fn every_public_item_is_documented() {
    let kinds = ["fn ", "async fn ", "struct ", "enum ", "type ", "const ", "static ", "trait "];
    let mut missing = vec![];
    for (rel, text) in sources() {
        let lines: Vec<&str> = text.lines().collect();
        for (i, line) in lines.iter().enumerate() {
            let Some(rest) = line.trim_start().strip_prefix("pub ") else {
                continue;
            };
            if !kinds.iter().any(|k| rest.starts_with(k)) {
                continue;
            }
            let above = lines[..i].iter().rev().map(|l| l.trim()).find(|l| !l.starts_with("#["));
            if !above.is_some_and(|l| l.starts_with("///")) {
                missing.push(format!("{rel}:{}: {}", i + 1, line.trim()));
            }
        }
    }
    assert!(missing.is_empty(), "public items without a /// comment:\n{}", missing.join("\n"));
}

#[test]
fn every_file_with_code_has_tests() {
    for (rel, text) in sources() {
        let exempt = UNTESTED.iter().any(|(f, _)| *f == rel);
        if !exempt && !only_declares(&text) {
            assert!(text.contains("#[cfg(test)]"), "{rel} has no tests. Add a tests module, or list it in UNTESTED with the reason");
        }
    }
}

#[test]
fn reads_feature_uses() {
    let text = "use crate::features::{board, intel::x};\nlet a = crate::features::packages::packages(s);";
    assert_eq!(uses(text), BTreeSet::from(["board".to_string(), "intel".to_string(), "packages".to_string()]));
    assert_eq!(feature("features/intel/rows.rs"), Some("intel"));
    assert_eq!(feature("shared/model.rs"), None);
    assert!(only_declares("//! Doc\nmod a;\n\npub use a::b;\n") && !only_declares("fn a() {}"));
}
