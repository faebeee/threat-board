//! GitHub Actions: which actions the workflows run, whether they are pinned, and the versions that the
//! vulnerability check treats like packages.
use crate::features::containers;
use crate::shared::findings::{AddRisk, Place};
use crate::shared::model::*;
use crate::shared::naming::ACTIONS;
use regex::Regex;
use std::collections::{BTreeMap, HashSet};
use std::sync::LazyLock;

/// Whether a relative path is a GitHub workflow or action definition.
pub fn is_workflow(rel: &str) -> bool {
    let yaml = rel.ends_with(".yml") || rel.ends_with(".yaml");
    let rel = format!("/{rel}");
    yaml && (rel.contains("/.github/workflows/") || rel.ends_with("/action.yml") || rel.ends_with("/action.yaml"))
}

static USES: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"^\s*(?:-\s*)?uses:\s*['"]?([\w.-]+/[\w.-]+)(?:/[^@\s'"]+)?@([\w./+-]+)['"]?\s*(?:#\s*(.*))?$"#).unwrap());
static SETUP: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"^\s*(node|python|ruby|php|go)-version:\s*['"]?v?(\d+(?:\.\d+)*)(?:\.x)?['"]?\s*(?:#.*)?$"#).unwrap());
static VERSION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\bv?(\d+(?:\.\d+)*)\b").unwrap());

/// Whether a reference is a full commit id, the only kind nobody can move.
pub fn is_commit(reference: &str) -> bool {
    reference.len() >= 40 && reference.chars().all(|c| c.is_ascii_hexdigit())
}

/// Whether a reference looks like a release tag, such as v4 or 1.2.3.
fn is_release_tag(reference: &str) -> bool {
    reference.trim_start_matches('v').starts_with(|c: char| c.is_ascii_digit())
}

/// Actions, runtime versions and images a workflow uses.
pub fn read(text: &str, rel: &str, out: &mut Threats) {
    for (i, line) in text.lines().enumerate() {
        if let Some(c) = USES.captures(line) {
            let reference = c[2].to_string();
            let version = if is_commit(&reference) {
                c.get(3).and_then(|m| VERSION.captures(m.as_str())).map(|v| v[1].to_string())
            } else {
                is_release_tag(&reference).then(|| reference.clone())
            };
            out.actions.push(ActionUse { name: c[1].to_string(), reference, version, path: rel.into(), line: i + 1 });
        } else if let Some(c) = SETUP.captures(line) {
            let product = if &c[1] == "node" { "nodejs" } else { &c[1] };
            out.runtimes.push(Runtime { product: product.into(), version: c[2].into(), path: rel.into(), line: i + 1 });
        } else if let Some(image) = line.trim().strip_prefix("image:").map(containers::clean_yaml).filter(|i| containers::is_image(i)) {
            out.images.push(ImageUse { image, path: rel.into(), line: i + 1 });
        }
    }
}

/// Actions with a known version, in the shape the vulnerability check works with.
pub fn as_packages(t: &Threats) -> Vec<Installed> {
    let mut seen = HashSet::new();
    t.actions
        .iter()
        .filter_map(|a| Some((a, a.version.clone()?)))
        .filter(|(a, v)| seen.insert((a.name.clone(), v.clone(), a.path.clone())))
        .map(|(a, version)| Installed {
            ecosystem: ACTIONS.into(),
            name: a.name.clone(),
            version,
            direct: true,
            dev: false,
            lockfile: a.path.clone(),
            via: vec![],
        })
        .collect()
}

/// One risk per action and reference that someone else can move: a branch, or a tag outside GitHub's own.
pub fn risks(f: &Folder, add: &mut AddRisk) {
    let t = &f.scan.threats;
    // Actions that someone else can change under you.
    let mut actions: BTreeMap<(&str, &str), Vec<Place>> = BTreeMap::new();
    for a in t.actions.iter().filter(|a| !is_commit(&a.reference)) {
        let org = a.name.split('/').next().unwrap_or_default().to_lowercase();
        // GitHub's own actions come with the platform you already trust to run the workflow.
        if org != t.owner && !matches!(&*org, "actions" | "github") {
            actions.entry((&a.name, &a.reference)).or_default().push(Place { path: a.path.clone(), line: a.line });
        }
    }
    for ((name, reference), places) in actions {
        let tag = is_release_tag(reference);
        add(
            "action",
            format!("{name}@{reference}"),
            if tag { "low" } else { "moderate" },
            format!("{name}@{reference} is not pinned"),
            format!(
                "This action follows {}, so whoever controls it can change the code that runs in your workflow, with access to its secrets.",
                if tag { "a tag that can be moved" } else { "a branch" }
            ),
            "Pin it to the full commit id. Dependabot and Renovate can keep pinned actions up to date.".into(),
            places,
            format!("https://github.com/{name}"),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_workflows() {
        let mut t = Threats::default();
        let sha = "34e114876b0b11c390a56381ad16ebd13914f8d5";
        let y = format!(
            "steps:\n  - uses: actions/checkout@v4\n  - uses: acme/deploy/sub@main # x\n  - uses: 'tj-actions/changed-files@{sha}' # v44.5.1\n  - uses: ./local\n  - uses: docker://alpine:3\n    with:\n      node-version: 16\n      python-version: ${{{{ matrix.p }}}}\n"
        );
        read(&y, ".github/workflows/ci.yml", &mut t);
        let got: Vec<_> = t.actions.iter().map(|a| (a.name.as_str(), a.version.as_deref(), a.line)).collect();
        assert_eq!(got, [("actions/checkout", Some("v4"), 2), ("acme/deploy", None, 3), ("tj-actions/changed-files", Some("44.5.1"), 4)]);
        assert_eq!((t.runtimes.len(), t.runtimes[0].version.as_str()), (1, "16"));
    }

    #[test]
    fn checks_actions_like_packages() {
        let mut f = Folder { id: "f".into(), ..Default::default() };
        let a = |name: &str, reference: &str, version: Option<&str>| ActionUse {
            name: name.into(),
            reference: reference.into(),
            version: version.map(Into::into),
            path: "ci.yml".into(),
            line: 1,
        };
        f.scan.threats.owner = "acme".into();
        f.scan.threats.actions = vec![
            a("actions/checkout", "v4", Some("v4")),
            a("acme/own", "main", None),
            a("x/tool", "v2", Some("v2")),
            a("x/tool", "v2", Some("v2")),
            a("y/b", "main", None),
        ];
        let pkgs = as_packages(&f.scan.threats);
        assert_eq!(pkgs.iter().map(|p| (p.name.as_str(), p.version.as_str())).collect::<Vec<_>>(), [("actions/checkout", "v4"), ("x/tool", "v2")]);
        let mut got = vec![];
        risks(&f, &mut |_, id, severity, _, _, _, places, _| got.push((id, severity, places.len())));
        assert_eq!(got, [("x/tool@v2".to_string(), "low", 2), ("y/b@main".to_string(), "moderate", 1)]);
        assert!(is_workflow(".github/workflows/ci.yml") && is_workflow("tools/action.yaml") && !is_workflow(".github/dependabot.yml"));
        assert!(is_commit("34e114876b0b11c390a56381ad16ebd13914f8d5") && !is_commit("v4"));
    }
}
