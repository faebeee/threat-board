//! Turns lockfiles into a flat list of installed packages.
//!
//! Where the format allows it we walk the dependency graph, so a package is only marked `dev`
//! when nothing but development dependencies lead to it. When in doubt it counts as runtime.
use crate::shared::naming::py_name;
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};

/// A package as one lockfile records it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Pkg {
    pub name: String,
    pub version: String,
    pub direct: bool,
    pub dev: bool,
    /// The shortest chain of packages that pulls it in, from one the project declares down to its parent. Empty for
    /// a direct package, and where the format gives no graph.
    pub via: Vec<String>,
}

/// The packages of one lockfile, and what to tell the user when it could only be read in part.
pub struct Parsed {
    pub packages: Vec<Pkg>,
    pub warning: Option<String>,
}

type Res<T> = Result<T, String>;

/// Ecosystem name as OSV spells it.
pub fn ecosystem(file: &str) -> Option<&'static str> {
    Some(match file {
        "package-lock.json" | "npm-shrinkwrap.json" | "yarn.lock" | "pnpm-lock.yaml" | "bun.lock" => "npm",
        "Cargo.lock" => "crates.io",
        "poetry.lock" | "uv.lock" | "pdm.lock" | "Pipfile.lock" => "PyPI",
        "go.mod" => "Go",
        "Gemfile.lock" => "RubyGems",
        "composer.lock" => "Packagist",
        "gradle.lockfile" | "pom.xml" => "Maven",
        "packages.lock.json" => "NuGet",
        f if f.starts_with("requirements") && f.ends_with(".txt") => "PyPI",
        _ => return None,
    })
}

/// Files that declare dependencies without pinning the whole tree.
pub fn manifest_ecosystem(file: &str) -> Option<&'static str> {
    Some(match file {
        "package.json" => "npm",
        "Cargo.toml" => "crates.io",
        "pyproject.toml" | "Pipfile" => "PyPI",
        "Gemfile" => "RubyGems",
        "composer.json" => "Packagist",
        "build.gradle" | "build.gradle.kts" | "libs.versions.toml" => "Maven",
        f if f.ends_with(".csproj") => "NuGet",
        _ => return None,
    })
}

/// `name@version` of every package an npm lockfile marks as running a script on install.
pub fn flagged_in_text(text: &str) -> HashSet<String> {
    let v: Value = serde_json::from_str(text).unwrap_or_default();
    let packages = v["packages"].as_object().into_iter().flatten();
    packages
        .filter(|(_, p)| p["hasInstallScript"] == true)
        .filter_map(|(k, p)| Some(format!("{}@{}", p["name"].as_str().or(k.rsplit("node_modules/").next())?, p["version"].as_str()?)))
        .collect()
}

/// Reads a lockfile. `manifests` are the files that declare what the project uses directly.
pub fn parse(path: &Path, manifests: &[PathBuf]) -> Res<Parsed> {
    let file = path.file_name().and_then(|f| f.to_str()).unwrap_or_default();
    let text = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    if file == "pom.xml" {
        return pom(&text, Some(path));
    }
    parse_text(file, &text, manifests)
}

/// Reads a `pom.xml`, which is no lockfile but the most a Maven project has.
fn pom(text: &str, path: Option<&Path>) -> Res<Parsed> {
    let (packages, unknown) = super::maven::pom(text, path)?;
    let mut warning = (!packages.is_empty()).then(|| "Only declared dependencies are checked: a pom.xml does not say what they pull in".to_string());
    if unknown > 0 {
        let count = if unknown == 1 { "1 dependency gets its version".to_string() } else { format!("{unknown} dependencies get their versions") };
        warning = Some(format!("{count} from elsewhere, such as an imported BOM, and cannot be checked. What dependencies pull in is not known either"));
    }
    Ok(Parsed { packages, warning })
}

/// Parses the contents of a lockfile called `file`, for example an older version read from git.
pub fn parse_text(file: &str, text: &str, manifests: &[PathBuf]) -> Res<Parsed> {
    if file == "pom.xml" {
        return pom(text, None);
    }
    let mut warning = None;
    let mut packages = match file {
        "package-lock.json" | "npm-shrinkwrap.json" => npm(text, &js_roots(manifests))?,
        "yarn.lock" => yarn(text, &js_roots(manifests))?,
        "pnpm-lock.yaml" => pnpm(text)?,
        "bun.lock" => bun(text)?,
        "Cargo.lock" => cargo(text, manifests)?,
        "poetry.lock" | "uv.lock" | "pdm.lock" => python_lock(text, manifests)?,
        "Pipfile.lock" => pipfile(text, manifests)?,
        "go.mod" => go_mod(text),
        "Gemfile.lock" => gemfile(text),
        "composer.lock" => composer(text, manifests)?,
        "gradle.lockfile" => gradle(text, manifests),
        "packages.lock.json" => nuget(text)?,
        _ => {
            let (p, loose) = requirements(text, file);
            if loose > 0 {
                warning = Some(format!(
                    "{loose} {} without an exact version (==) and cannot be checked",
                    if loose == 1 { "requirement is" } else { "requirements are" }
                ));
            }
            p
        }
    };
    // Several copies of one version can exist; keep the most exposed reading of it.
    let mut merged: HashMap<(String, String), Pkg> = HashMap::new();
    for p in packages.drain(..) {
        merged
            .entry((p.name.clone(), p.version.clone()))
            .and_modify(|m| {
                m.direct |= p.direct;
                m.dev &= p.dev;
            })
            .or_insert(p);
    }
    let mut packages: Vec<_> = merged.into_values().collect();
    packages.sort_by(|a, b| (&a.name, &a.version).cmp(&(&b.name, &b.version)));
    Ok(Parsed { packages, warning })
}

// ---------------------------------------------------------------- graph

#[derive(Default)]
struct Graph {
    nodes: Vec<(String, String)>,
    edges: Vec<Vec<usize>>,
    prod: Vec<usize>,
    dev: Vec<usize>,
}

impl Graph {
    fn add(&mut self, name: &str, version: &str) -> usize {
        self.nodes.push((name.into(), version.into()));
        self.edges.push(vec![]);
        self.nodes.len() - 1
    }

    fn reach(&self, roots: &[usize]) -> HashSet<usize> {
        let mut seen: HashSet<usize> = roots.iter().copied().collect();
        let mut todo = roots.to_vec();
        while let Some(n) = todo.pop() {
            for &d in &self.edges[n] {
                if seen.insert(d) {
                    todo.push(d);
                }
            }
        }
        seen
    }

    /// For each node, the node it is first reached from, walking breadth first from the runtime roots and then the
    /// development ones, so the chain to it is as short as it can be and goes through runtime packages where it can.
    fn parents(&self) -> Vec<Option<usize>> {
        let mut parent = vec![None; self.nodes.len()];
        let mut seen: HashSet<usize> = HashSet::new();
        for roots in [&self.prod, &self.dev] {
            let mut queue: VecDeque<usize> = roots.iter().copied().filter(|&r| seen.insert(r)).collect();
            while let Some(n) = queue.pop_front() {
                for &d in &self.edges[n] {
                    if seen.insert(d) {
                        parent[d] = Some(n);
                        queue.push_back(d);
                    }
                }
            }
        }
        parent
    }

    /// The names on the way from a root down to node `i`'s parent.
    fn via(&self, parent: &[Option<usize>], i: usize) -> Vec<String> {
        let mut chain = vec![];
        let mut at = parent[i];
        while let Some(p) = at {
            chain.push(self.nodes[p].0.clone());
            at = parent[p];
        }
        chain.reverse();
        chain
    }

    fn finish(self) -> Vec<Pkg> {
        let prod = self.reach(&self.prod);
        let dev = self.reach(&self.dev);
        let direct: HashSet<usize> = self.prod.iter().chain(&self.dev).copied().collect();
        let parent = self.parents();
        let via: Vec<Vec<String>> = (0..self.nodes.len()).map(|i| if direct.contains(&i) { vec![] } else { self.via(&parent, i) }).collect();
        self.nodes
            .into_iter()
            .zip(via)
            .enumerate()
            .map(|(i, ((name, version), via))| Pkg { name, version, direct: direct.contains(&i), dev: dev.contains(&i) && !prod.contains(&i), via })
            .collect()
    }
}

/// Dependency names and ranges declared by the project itself.
#[derive(Default)]
struct Roots {
    prod: Vec<(String, String)>,
    dev: Vec<(String, String)>,
}

fn pairs(v: Option<&Value>) -> Vec<(String, String)> {
    v.and_then(Value::as_object).map(|o| o.iter().map(|(k, v)| (k.clone(), v.as_str().unwrap_or_default().to_string())).collect()).unwrap_or_default()
}

fn js_root(v: &Value, r: &mut Roots) {
    r.prod.extend(pairs(v.get("dependencies")));
    r.prod.extend(pairs(v.get("optionalDependencies")));
    r.dev.extend(pairs(v.get("devDependencies")));
}

fn js_roots(manifests: &[PathBuf]) -> Roots {
    let mut r = Roots::default();
    for m in manifests.iter().filter(|m| m.ends_with("package.json")) {
        if let Some(v) = std::fs::read_to_string(m).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
            js_root(&v, &mut r);
        }
    }
    r
}

fn json(text: &str) -> Res<Value> {
    serde_json::from_str(text).map_err(|e| e.to_string())
}

/// Registry versions start with a digit; links, files and git URLs do not.
fn is_version(v: &str) -> bool {
    v.starts_with(|c: char| c.is_ascii_digit())
}

/// Splits `@scope/name@rest` at the separator, not at the scope.
fn split_at_sign(s: &str) -> Option<(&str, &str)> {
    let i = s.get(1..)?.find('@')? + 1;
    Some((&s[..i], &s[i + 1..]))
}

// ---------------------------------------------------------------- JavaScript

/// For each package of an npm lockfile (v2 and v3), the shortest chain of package names that pulls it in, found by
/// resolving each dependency the way Node does: in the nearest `node_modules` going up. Runtime dependencies are
/// followed before development ones, so a chain goes through runtime packages where it can.
fn npm_chains(packages: &serde_json::Map<String, Value>) -> HashMap<&str, Vec<String>> {
    let name_of = |key: &str| -> String {
        let p = &packages[key];
        p.get("name").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| key.rsplit("node_modules/").next().unwrap_or(key).to_string())
    };
    // Where `name`, needed by the package at `from`, is installed; links lead to the workspace they point at.
    let resolve = |from: &str, name: &str| -> Option<&str> {
        let mut base = Some(from);
        while let Some(b) = base {
            let candidate = if b.is_empty() { format!("node_modules/{name}") } else { format!("{b}/node_modules/{name}") };
            if let Some((key, p)) = packages.get_key_value(&candidate) {
                return match p.get("resolved").and_then(Value::as_str).filter(|_| p.get("link").and_then(Value::as_bool) == Some(true)) {
                    Some(target) => packages.get_key_value(target).map(|(k, _)| k.as_str()),
                    None => Some(key.as_str()),
                };
            }
            base = match b.rfind("/node_modules/") {
                Some(i) => Some(&b[..i]),
                None if b.is_empty() => None,
                None => Some(""),
            };
        }
        None
    };
    let deps = |key: &str, sections: &[&str]| -> Vec<String> {
        sections.iter().flat_map(|s| packages[key].get(*s).and_then(Value::as_object).into_iter().flat_map(|o| o.keys().cloned())).collect()
    };
    let importers: Vec<&str> = packages.keys().map(String::as_str).filter(|k| !k.contains("node_modules/")).collect();
    let mut chains: HashMap<&str, Vec<String>> = HashMap::new();
    for sections in [&["dependencies", "optionalDependencies"][..], &["devDependencies"][..]] {
        let mut queue: VecDeque<&str> = VecDeque::new();
        for &root in &importers {
            for name in deps(root, sections) {
                if let Some(key) = resolve(root, &name).filter(|k| k.contains("node_modules/"))
                    && !chains.contains_key(key)
                {
                    chains.insert(key, vec![]);
                    queue.push_back(key);
                }
            }
        }
        while let Some(at) = queue.pop_front() {
            let mut via = chains[at].clone();
            via.push(name_of(at));
            for name in deps(at, &["dependencies", "optionalDependencies"]) {
                if let Some(key) = resolve(at, &name).filter(|k| k.contains("node_modules/"))
                    && !chains.contains_key(key)
                {
                    chains.insert(key, via.clone());
                    queue.push_back(key);
                }
            }
        }
    }
    chains
}

fn npm(text: &str, manifest_roots: &Roots) -> Res<Vec<Pkg>> {
    let v = json(text)?;
    let mut out = vec![];
    if let Some(packages) = v.get("packages").and_then(Value::as_object) {
        // Keys without node_modules are the root project and its workspaces.
        let mut roots = HashSet::new();
        for (dir, p) in packages.iter().filter(|(k, _)| !k.contains("node_modules/")) {
            let mut r = Roots::default();
            js_root(p, &mut r);
            for (name, _) in r.prod.into_iter().chain(r.dev) {
                if !dir.is_empty() {
                    roots.insert(format!("{dir}/node_modules/{name}"));
                }
                roots.insert(format!("node_modules/{name}"));
            }
        }
        let chains = npm_chains(packages);
        for (key, p) in packages {
            let Some(i) = key.rfind("node_modules/") else {
                continue;
            };
            if p.get("link").and_then(Value::as_bool) == Some(true) {
                continue;
            }
            let Some(version) = p.get("version").and_then(Value::as_str).filter(|v| is_version(v)) else {
                continue;
            };
            out.push(Pkg {
                name: p.get("name").and_then(Value::as_str).unwrap_or(&key[i + 13..]).into(),
                version: version.into(),
                direct: roots.contains(key),
                dev: p.get("dev").and_then(Value::as_bool).unwrap_or(false),
                via: chains.get(key.as_str()).cloned().unwrap_or_default(),
            });
        }
    } else if let Some(deps) = v.get("dependencies") {
        let direct: HashSet<&str> = manifest_roots.prod.iter().chain(&manifest_roots.dev).map(|(n, _)| n.as_str()).collect();
        fn walk(deps: &Value, top: Option<&HashSet<&str>>, out: &mut Vec<Pkg>) {
            for (name, p) in deps.as_object().into_iter().flatten() {
                if let Some(version) = p.get("version").and_then(Value::as_str) {
                    let (name, version) = match version.strip_prefix("npm:").and_then(split_at_sign) {
                        Some((n, v)) => (n, v),
                        None => (name.as_str(), version),
                    };
                    if is_version(version) {
                        out.push(Pkg {
                            name: name.into(),
                            version: version.into(),
                            direct: top.is_some_and(|d| d.contains(name)),
                            dev: p.get("dev").and_then(Value::as_bool).unwrap_or(false),
                            via: vec![],
                        });
                    }
                }
                if let Some(nested) = p.get("dependencies") {
                    walk(nested, None, out);
                }
            }
        }
        walk(deps, Some(&direct), &mut out);
    }
    Ok(out)
}

fn yarn(text: &str, roots: &Roots) -> Res<Vec<Pkg>> {
    struct Entry {
        specs: Vec<String>,
        name: String,
        version: String,
        deps: Vec<(String, String)>,
    }
    let mut entries: Vec<Entry> = vec![];

    if text.contains("__metadata:") {
        let v: Value = serde_yaml_ng::from_str(text).map_err(|e| e.to_string())?;
        for (key, p) in v.as_object().into_iter().flatten().filter(|(k, _)| *k != "__metadata") {
            let resolution = p["resolution"].as_str().unwrap_or_default();
            let Some((name, locator)) = split_at_sign(resolution) else {
                continue;
            };
            if !locator.starts_with("npm:") {
                continue;
            }
            let version = p["version"].as_str().map(str::to_string).unwrap_or_else(|| p["version"].to_string());
            entries.push(Entry { specs: key.split(", ").map(str::to_string).collect(), name: name.into(), version, deps: pairs(p.get("dependencies")) });
        }
    } else {
        let clean = |s: &str| s.trim().trim_matches('"').to_string();
        let mut in_deps = false;
        for line in text.lines().filter(|l| !l.trim().is_empty() && !l.starts_with('#')) {
            let indent = line.len() - line.trim_start().len();
            let t = line.trim();
            if indent == 0 {
                let specs: Vec<String> = t.trim_end_matches(':').split(", ").map(clean).collect();
                let (name, range) = split_at_sign(&specs[0]).unwrap_or((&specs[0], ""));
                // `alias@npm:real@range`
                let name = range.strip_prefix("npm:").and_then(split_at_sign).map_or(name, |(n, _)| n).to_string();
                entries.push(Entry { specs, name, version: String::new(), deps: vec![] });
            } else if let Some(e) = entries.last_mut() {
                if indent == 2 {
                    in_deps = matches!(t, "dependencies:" | "optionalDependencies:");
                    if let Some(v) = t.strip_prefix("version ") {
                        e.version = clean(v);
                    }
                } else if in_deps && let Some((n, r)) = t.split_once(' ') {
                    e.deps.push((clean(n), clean(r)));
                }
            }
        }
    }

    let mut g = Graph::default();
    let mut by_spec = HashMap::new();
    for e in &entries {
        let i = g.add(&e.name, &e.version);
        for s in &e.specs {
            by_spec.insert(s.clone(), i);
        }
    }
    let find = |(n, r): &(String, String)| by_spec.get(&format!("{n}@{r}")).or_else(|| by_spec.get(&format!("{n}@npm:{r}"))).copied();
    for (i, e) in entries.iter().enumerate() {
        g.edges[i] = e.deps.iter().filter_map(find).collect();
    }
    g.prod = roots.prod.iter().filter_map(find).collect();
    g.dev = roots.dev.iter().filter_map(find).collect();
    Ok(g.finish().into_iter().filter(|p| is_version(&p.version)).collect())
}

fn pnpm(text: &str) -> Res<Vec<Pkg>> {
    let v: Value = serde_yaml_ng::from_str(text).map_err(|e| e.to_string())?;
    let mut g = Graph::default();
    let mut by_key: HashMap<String, usize> = HashMap::new();
    let mut bodies = vec![];
    // v9 moved the graph to `snapshots`; older versions keep it in `packages`.
    let table = v.get("snapshots").or_else(|| v.get("packages"));
    for (key, body) in table.and_then(Value::as_object).into_iter().flatten() {
        let bare = key.trim_start_matches('/').split('(').next().unwrap_or_default();
        let parsed = split_at_sign(bare).or_else(|| bare.rsplit_once('/'));
        let Some((name, version)) = parsed else {
            continue;
        };
        let version = version.split('_').next().unwrap_or(version);
        if !is_version(version) {
            continue;
        }
        let i = g.add(name, version);
        by_key.insert(key.clone(), i);
        bodies.push(body);
    }
    let find = |name: &str, version: &str| {
        [version.to_string(), format!("{name}@{version}"), format!("/{name}@{version}"), format!("/{name}/{version}")]
            .iter()
            .find_map(|k| by_key.get(k).copied())
    };
    let version_of = |v: &Value| v.as_str().or_else(|| v["version"].as_str()).map(str::to_string);
    let resolve =
        |v: Option<&Value>| -> Vec<usize> { v.and_then(Value::as_object).into_iter().flatten().filter_map(|(n, v)| find(n, &version_of(v)?)).collect() };
    for (i, body) in bodies.iter().enumerate() {
        g.edges[i] = resolve(body.get("dependencies"));
        g.edges[i].extend(resolve(body.get("optionalDependencies")));
    }
    let importers: Vec<&Value> = v.get("importers").and_then(Value::as_object).map(|o| o.values().collect()).unwrap_or_else(|| vec![&v]);
    for imp in importers {
        g.prod.extend(resolve(imp.get("dependencies")));
        g.prod.extend(resolve(imp.get("optionalDependencies")));
        g.dev.extend(resolve(imp.get("devDependencies")));
    }
    Ok(g.finish())
}

fn bun(text: &str) -> Res<Vec<Pkg>> {
    let v: Value = json5::from_str(text).map_err(|e| e.to_string())?;
    let mut g = Graph::default();
    let mut by_key: HashMap<&str, usize> = HashMap::new();
    let mut bodies = vec![];
    for (key, p) in v["packages"].as_object().into_iter().flatten() {
        let Some((name, version)) = p[0].as_str().and_then(split_at_sign) else {
            continue;
        };
        if !is_version(version) {
            continue;
        }
        by_key.insert(key, g.add(name, version));
        bodies.push((key.as_str(), p.as_array().and_then(|a| a.iter().find(|x| x.is_object()))));
    }
    // Nested copies are keyed `parent/child`; look in the closest parent first.
    let find = |from: &str, dep: &str| {
        let mut scope = from;
        loop {
            if !scope.is_empty()
                && let Some(&i) = by_key.get(format!("{scope}/{dep}").as_str())
            {
                return Some(i);
            }
            match scope.rfind('/') {
                Some(i) => scope = &scope[..i],
                None => return by_key.get(dep).copied(),
            }
        }
    };
    for (i, (key, body)) in bodies.iter().enumerate() {
        let Some(body) = body else { continue };
        let mut r = Roots::default();
        js_root(body, &mut r);
        g.edges[i] = r.prod.iter().filter_map(|(n, _)| find(key, n)).collect();
    }
    for ws in v["workspaces"].as_object().into_iter().flatten().map(|(_, w)| w) {
        let mut r = Roots::default();
        js_root(ws, &mut r);
        let scope = ws["name"].as_str().unwrap_or_default();
        g.prod.extend(r.prod.iter().filter_map(|(n, _)| find(scope, n)));
        g.dev.extend(r.dev.iter().filter_map(|(n, _)| find(scope, n)));
    }
    Ok(g.finish())
}

// ---------------------------------------------------------------- TOML based

fn toml_value(text: &str) -> Res<Value> {
    toml::from_str::<Value>(text).map_err(|e| e.to_string())
}

fn tomls<'a>(manifests: &'a [PathBuf], name: &'a str) -> impl Iterator<Item = Value> + 'a {
    manifests.iter().filter(move |m| m.ends_with(name)).filter_map(|m| toml_value(&std::fs::read_to_string(m).ok()?).ok())
}

fn cargo(text: &str, manifests: &[PathBuf]) -> Res<Vec<Pkg>> {
    let v = toml_value(text)?;
    let (mut prod, mut dev) = (HashSet::new(), HashSet::new());
    let names = |v: Option<&Value>, into: &mut HashSet<String>| {
        for (k, d) in v.and_then(Value::as_object).into_iter().flatten() {
            into.insert(d["package"].as_str().unwrap_or(k).to_string());
        }
    };
    for m in tomls(manifests, "Cargo.toml") {
        let targets = m["target"].as_object().into_iter().flatten().map(|(_, t)| t);
        for t in std::iter::once(&m).chain(targets) {
            names(t.get("dependencies"), &mut prod);
            names(t.get("build-dependencies"), &mut prod);
            names(t.get("dev-dependencies"), &mut dev);
        }
    }

    let list = v["package"].as_array().cloned().unwrap_or_default();
    let mut g = Graph::default();
    let mut index: HashMap<String, usize> = HashMap::new();
    for p in &list {
        let (n, ver) = (p["name"].as_str().unwrap_or_default(), p["version"].as_str().unwrap_or_default());
        let i = g.add(n, ver);
        index.insert(format!("{n} {ver}"), i);
        index.insert(n.into(), i);
    }
    let is_local = |p: &Value| p.get("source").is_none();
    for (i, p) in list.iter().enumerate() {
        let deps: Vec<(String, usize)> = p["dependencies"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .filter_map(|d| {
                let mut w = d.split(' ');
                let name = w.next()?;
                let key = w.next().map_or(name.to_string(), |v| format!("{name} {v}"));
                Some((name.to_string(), *index.get(&key)?))
            })
            .collect();
        if is_local(p) {
            for (name, d) in deps.into_iter().filter(|(_, d)| !is_local(&list[*d])) {
                if dev.contains(&name) && !prod.contains(&name) { g.dev.push(d) } else { g.prod.push(d) }
            }
        } else {
            g.edges[i] = deps.into_iter().map(|(_, d)| d).collect();
        }
    }
    Ok(g.finish()
        .into_iter()
        .zip(&list)
        .filter(|(_, p)| p["source"].as_str().is_some_and(|s| s.contains("crates.io-index") || s.contains("index.crates.io")))
        .map(|(pkg, _)| pkg)
        .collect())
}

/// The distribution name at the start of a PEP 508 requirement.
fn pep508_name(s: &str) -> String {
    py_name(s.trim().split(|c: char| !(c.is_alphanumeric() || "-_.".contains(c))).next().unwrap_or_default())
}

fn python_roots(manifests: &[PathBuf]) -> (HashSet<String>, HashSet<String>) {
    let (mut prod, mut dev) = (HashSet::new(), HashSet::new());
    let list = |v: &Value| -> Vec<String> { v.as_array().into_iter().flatten().filter_map(Value::as_str).map(pep508_name).collect() };
    let keys = |v: &Value| -> Vec<String> { v.as_object().into_iter().flatten().map(|(k, _)| py_name(k)).filter(|k| k != "python").collect() };
    for m in tomls(manifests, "pyproject.toml") {
        prod.extend(list(&m["project"]["dependencies"]));
        for (_, g) in m["project"]["optional-dependencies"].as_object().into_iter().flatten() {
            prod.extend(list(g));
        }
        for (_, g) in m["dependency-groups"].as_object().into_iter().flatten() {
            dev.extend(list(g));
        }
        let poetry = &m["tool"]["poetry"];
        prod.extend(keys(&poetry["dependencies"]));
        dev.extend(keys(&poetry["dev-dependencies"]));
        for (_, g) in poetry["group"].as_object().into_iter().flatten() {
            dev.extend(keys(&g["dependencies"]));
        }
        dev.extend(list(&m["tool"]["uv"]["dev-dependencies"]));
    }
    for m in tomls(manifests, "Pipfile") {
        prod.extend(keys(&m["packages"]));
        dev.extend(keys(&m["dev-packages"]));
    }
    (prod, dev)
}

fn python_lock(text: &str, manifests: &[PathBuf]) -> Res<Vec<Pkg>> {
    let v = toml_value(text)?;
    let (prod, dev) = python_roots(manifests);
    let list: Vec<&Value> = v["package"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|p| {
            // uv lists the project itself as a virtual or editable package.
            let s = &p["source"];
            ["virtual", "editable", "directory", "path", "git", "url"].iter().all(|k| s.get(k).is_none())
                && !matches!(s["type"].as_str(), Some("git" | "directory" | "file" | "url"))
                && p["version"].is_string()
        })
        .collect();
    let mut g = Graph::default();
    let mut index = HashMap::<String, Vec<usize>>::new();
    for p in &list {
        let name = py_name(p["name"].as_str().unwrap_or_default());
        let i = g.add(&name, p["version"].as_str().unwrap_or_default());
        index.entry(name).or_default().push(i);
    }
    let find = |n: &String| index.get(n).cloned().unwrap_or_default();
    for (i, p) in list.iter().enumerate() {
        let deps: Vec<String> = match &p["dependencies"] {
            Value::Object(o) => o.keys().map(|k| py_name(k)).collect(),
            Value::Array(a) => a.iter().filter_map(|d| d.as_str().map(pep508_name).or_else(|| d["name"].as_str().map(py_name))).collect(),
            _ => vec![],
        };
        g.edges[i] = deps.iter().flat_map(find).collect();
    }
    g.prod = prod.iter().flat_map(find).collect();
    g.dev = dev.iter().flat_map(find).collect();
    Ok(g.finish())
}

// ---------------------------------------------------------------- the rest

fn pipfile(text: &str, manifests: &[PathBuf]) -> Res<Vec<Pkg>> {
    let v = json(text)?;
    let (prod, dev_roots) = python_roots(manifests);
    let mut out = vec![];
    for (section, dev) in [("default", false), ("develop", true)] {
        for (name, p) in v[section].as_object().into_iter().flatten() {
            if let Some(version) = p["version"].as_str().and_then(|v| v.strip_prefix("==")) {
                let name = py_name(name);
                let direct = prod.contains(&name) || dev_roots.contains(&name);
                out.push(Pkg { name, version: version.into(), direct, dev, via: vec![] });
            }
        }
    }
    Ok(out)
}

fn requirements(text: &str, file: &str) -> (Vec<Pkg>, usize) {
    let dev = ["dev", "test", "lint", "doc"].iter().any(|w| file.contains(w));
    let (mut out, mut loose) = (vec![], 0);
    for line in text.lines() {
        let line = line.split(" #").next().unwrap_or_default().trim().trim_end_matches('\\').trim();
        if line.is_empty() || line.starts_with(['#', '-', '.', '/']) {
            continue;
        }
        let spec = line.split([';', ' ']).next().unwrap_or(line);
        match line.replace(' ', "").split(';').next().and_then(|s| s.split_once("==")) {
            Some((name, version)) if !version.contains('*') => out.push(Pkg {
                name: pep508_name(name),
                version: version.trim_start_matches('=').split(',').next().unwrap_or(version).split("--hash").next().unwrap_or(version).into(),
                direct: true,
                dev,
                via: vec![],
            }),
            _ if !spec.contains("://") => loose += 1,
            _ => {}
        }
    }
    (out, loose)
}

fn go_mod(text: &str) -> Vec<Pkg> {
    let mut out = vec![];
    let mut block = false;
    for line in text.lines().map(str::trim) {
        let body = if line.starts_with("require (") {
            block = true;
            continue;
        } else if line == ")" {
            block = false;
            continue;
        } else if block {
            line
        } else if let Some(r) = line.strip_prefix("require ") {
            r
        } else {
            continue;
        };
        let mut w = body.split_whitespace();
        if let (Some(name), Some(version)) = (w.next(), w.next())
            && let Some(version) = version.strip_prefix('v')
        {
            out.push(Pkg {
                name: name.into(),
                version: version.trim_end_matches("+incompatible").into(),
                direct: !body.contains("// indirect"),
                dev: false,
                via: vec![],
            });
        }
    }
    out
}

fn gemfile(text: &str) -> Vec<Pkg> {
    let (mut section, mut out, mut direct) = ("", vec![], HashSet::new());
    for line in text.lines() {
        if !line.starts_with(' ') {
            section = line.trim();
        } else if section == "GEM" && line.starts_with("    ") && !line.starts_with("     ") {
            if let Some((name, v)) = line.trim().split_once(" (") {
                // Platform gems look like `nokogiri (1.15.0-x86_64-darwin)`.
                let version = v.trim_end_matches(')').split('-').next().unwrap_or(v);
                out.push(Pkg { name: name.into(), version: version.into(), direct: false, dev: false, via: vec![] });
            }
        } else if section == "DEPENDENCIES" {
            direct.insert(line.trim().split([' ', '!']).next().unwrap_or_default().to_string());
        }
    }
    for p in &mut out {
        p.direct = direct.contains(&p.name);
    }
    out
}

fn composer(text: &str, manifests: &[PathBuf]) -> Res<Vec<Pkg>> {
    let v = json(text)?;
    let mut direct = HashSet::new();
    for m in manifests.iter().filter(|m| m.ends_with("composer.json")) {
        if let Some(m) = std::fs::read_to_string(m).ok().and_then(|t| json(&t).ok()) {
            for s in ["require", "require-dev"] {
                direct.extend(pairs(m.get(s)).into_iter().map(|(n, _)| n.to_lowercase()));
            }
        }
    }
    let mut out = vec![];
    for (section, dev) in [("packages", false), ("packages-dev", true)] {
        for p in v[section].as_array().into_iter().flatten() {
            let (Some(name), Some(version)) = (p["name"].as_str(), p["version"].as_str()) else {
                continue;
            };
            let version = version.trim_start_matches('v');
            if is_version(version) {
                let name = name.to_lowercase();
                out.push(Pkg { direct: direct.contains(&name), name, version: version.into(), dev, via: vec![] });
            }
        }
    }
    Ok(out)
}

fn gradle(text: &str, manifests: &[PathBuf]) -> Vec<Pkg> {
    let declared: String = manifests.iter().filter_map(|m| std::fs::read_to_string(m).ok()).collect();
    text.lines()
        .filter(|l| !l.starts_with('#'))
        .filter_map(|l| {
            let (coord, confs) = l.split_once('=')?;
            let (name, version) = coord.rsplit_once(':')?;
            Some(Pkg {
                name: name.into(),
                version: version.into(),
                direct: declared.contains(name),
                dev: !confs.is_empty() && confs.split(',').all(|c| c.to_lowercase().contains("test")),
                via: vec![],
            })
        })
        .collect()
}

fn nuget(text: &str) -> Res<Vec<Pkg>> {
    let v = json(text)?;
    let mut out = vec![];
    for (_, framework) in v["dependencies"].as_object().into_iter().flatten() {
        for (name, p) in framework.as_object().into_iter().flatten() {
            if let Some(version) = p["resolved"].as_str() {
                out.push(Pkg { name: name.clone(), version: version.into(), direct: p["type"] == "Direct", dev: false, via: vec![] });
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn get<'a>(p: &'a [Pkg], name: &str) -> &'a Pkg {
        p.iter().find(|x| x.name == name).unwrap_or_else(|| panic!("{name} missing in {p:?}"))
    }
    fn check(p: &[Pkg], name: &str, version: &str, direct: bool, dev: bool) {
        let x = get(p, name);
        assert_eq!((x.version.as_str(), x.direct, x.dev), (version, direct, dev), "{name}");
    }
    fn roots() -> Roots {
        Roots { prod: vec![("a".into(), "^1.0.0".into())], dev: vec![("@s/d".into(), "^2.0.0".into())] }
    }

    #[test]
    fn npm_v3() {
        let p = npm(
            r#"{"lockfileVersion":3,"packages":{
            "":{"dependencies":{"a":"^1"},"devDependencies":{"@s/d":"^2"}},
            "pkgs/w":{"name":"w","dependencies":{"e":"1"}},
            "node_modules/w":{"resolved":"pkgs/w","link":true},
            "node_modules/a":{"version":"1.0.0"},
            "node_modules/a/node_modules/b":{"version":"3.0.0"},
            "node_modules/e":{"version":"5.0.0"},
            "node_modules/@s/d":{"version":"2.0.0","dev":true}}}"#,
            &Roots::default(),
        )
        .unwrap();
        check(&p, "a", "1.0.0", true, false);
        check(&p, "b", "3.0.0", false, false);
        check(&p, "e", "5.0.0", true, false);
        check(&p, "@s/d", "2.0.0", true, true);
        assert_eq!(p.len(), 4);
    }

    #[test]
    fn npm_chains_follow_node_resolution() {
        let p = npm(
            r#"{"lockfileVersion":3,"packages":{
            "":{"dependencies":{"a":"^1"},"devDependencies":{"d":"^2"}},
            "node_modules/a":{"version":"1.0.0","dependencies":{"b":"^3","c":"^1"}},
            "node_modules/a/node_modules/b":{"version":"3.0.0","dependencies":{"c":"^1"}},
            "node_modules/b":{"version":"2.0.0","dev":true},
            "node_modules/c":{"version":"1.0.0"},
            "node_modules/d":{"version":"2.0.0","dev":true,"dependencies":{"b":"^2","e":"^1"}},
            "node_modules/e":{"version":"1.0.0","dev":true}}}"#,
            &Roots::default(),
        )
        .unwrap();
        let via = |name: &str, version: &str| p.iter().find(|x| x.name == name && x.version == version).unwrap().via.clone();
        assert!(via("a", "1.0.0").is_empty());
        // The copy nested under a is the one a gets; the top-level one comes through the dev dependency.
        assert_eq!(via("b", "3.0.0"), ["a"]);
        assert_eq!(via("b", "2.0.0"), ["d"]);
        // Reached from a directly, which is shorter than through a's b.
        assert_eq!(via("c", "1.0.0"), ["a"]);
        assert_eq!(via("e", "1.0.0"), ["d"]);
    }

    #[test]
    fn npm_v1() {
        let p = npm(
            r#"{"lockfileVersion":1,"dependencies":{"a":{"version":"1.0.0","dependencies":{"b":{"version":"3.0.0"}}},"@s/d":{"version":"2.0.0","dev":true}}}"#,
            &roots(),
        )
        .unwrap();
        check(&p, "a", "1.0.0", true, false);
        check(&p, "b", "3.0.0", false, false);
        check(&p, "@s/d", "2.0.0", true, true);
    }

    #[test]
    fn yarn_classic_and_berry() {
        let classic = "# yarn lockfile v1\n\n\na@^1.0.0:\n  version \"1.0.0\"\n  dependencies:\n    b \"^3.0.0\"\n\n\"@s/d@^2.0.0\":\n  version \"2.0.0\"\n  dependencies:\n    c \"^4.0.0\"\n    b \"^3.0.0\"\n\nb@^3.0.0, b@^3.1.0:\n  version \"3.1.0\"\n\nc@^4.0.0:\n  version \"4.0.0\"\n";
        let berry = "__metadata:\n  version: 8\n\n\"a@npm:^1.0.0\":\n  version: 1.0.0\n  resolution: \"a@npm:1.0.0\"\n  dependencies:\n    b: \"npm:^3.0.0\"\n  linkType: hard\n\n\"@s/d@npm:^2.0.0\":\n  version: 2.0.0\n  resolution: \"@s/d@npm:2.0.0\"\n  dependencies:\n    c: \"npm:^4.0.0\"\n\n\"b@npm:^3.0.0\":\n  version: 3.1.0\n  resolution: \"b@npm:3.1.0\"\n\n\"c@npm:^4.0.0\":\n  version: 4.0.0\n  resolution: \"c@npm:4.0.0\"\n\n\"root@workspace:.\":\n  version: 0.0.0-use.local\n  resolution: \"root@workspace:.\"\n";
        for text in [classic, berry] {
            let p = yarn(text, &roots()).unwrap();
            check(&p, "a", "1.0.0", true, false);
            check(&p, "b", "3.1.0", false, false);
            check(&p, "@s/d", "2.0.0", true, true);
            check(&p, "c", "4.0.0", false, true);
            assert_eq!(p.len(), 4);
        }
    }

    #[test]
    fn pnpm_v9_and_v6() {
        let v9 = "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      a:\n        specifier: ^1\n        version: 1.0.0(b@3.0.0)\n    devDependencies:\n      '@s/d':\n        specifier: ^2\n        version: 2.0.0\npackages:\n  a@1.0.0: {}\nsnapshots:\n  a@1.0.0(b@3.0.0):\n    dependencies:\n      b: 3.0.0\n  b@3.0.0: {}\n  '@s/d@2.0.0':\n    dependencies:\n      c: 4.0.0\n  c@4.0.0: {}\n";
        let v6 = "lockfileVersion: '6.0'\ndependencies:\n  a:\n    specifier: ^1\n    version: 1.0.0(b@3.0.0)\ndevDependencies:\n  '@s/d':\n    specifier: ^2\n    version: 2.0.0\npackages:\n  /a@1.0.0(b@3.0.0):\n    dependencies:\n      b: 3.0.0\n  /b@3.0.0: {}\n  /@s/d@2.0.0:\n    dependencies:\n      c: 4.0.0\n  /c@4.0.0: {}\n";
        for text in [v9, v6] {
            let p = pnpm(text).unwrap();
            check(&p, "a", "1.0.0", true, false);
            check(&p, "b", "3.0.0", false, false);
            check(&p, "@s/d", "2.0.0", true, true);
            check(&p, "c", "4.0.0", false, true);
            // The chain that pulls each package in, from what the project declares down to its parent.
            assert!(get(&p, "a").via.is_empty());
            assert_eq!(get(&p, "b").via, ["a"]);
            assert_eq!(get(&p, "c").via, ["@s/d"]);
        }
    }

    #[test]
    fn shortest_chain_through_runtime_packages() {
        let mut g = Graph::default();
        let [a, b, c, d, dev] = ["a", "b", "c", "d", "dev"].map(|n| g.add(n, "1.0.0"));
        // a → b → c → d, and a → d directly; dev → c as well.
        g.edges[a] = vec![b, d];
        g.edges[b] = vec![c];
        g.edges[c] = vec![d];
        g.edges[dev] = vec![c];
        g.prod = vec![a];
        g.dev = vec![dev];
        let p = g.finish();
        assert_eq!(get(&p, "d").via, ["a"]);
        assert_eq!(get(&p, "c").via, ["a", "b"]);
        assert!(get(&p, "dev").via.is_empty());
    }

    #[test]
    fn bun_text_lock() {
        let p = bun(r#"{"lockfileVersion":1,"workspaces":{"":{"name":"x","dependencies":{"a":"^1",},"devDependencies":{"@s/d":"^2"},},},
          "packages":{"a":["a@1.0.0","",{"dependencies":{"b":"3"}},"sha"],"b":["b@2.0.0","",{},"sha"],"a/b":["b@3.0.0","",{},"sha"],"@s/d":["@s/d@2.0.0","",{"dependencies":{"b":"2"}},"sha"],}}"#).unwrap();
        check(&p, "a", "1.0.0", true, false);
        check(&p, "@s/d", "2.0.0", true, true);
        assert!(p.iter().any(|x| x.name == "b" && x.version == "3.0.0" && !x.dev));
        assert!(p.iter().any(|x| x.name == "b" && x.version == "2.0.0" && x.dev));
    }

    #[test]
    fn cargo_lock() {
        let dir = tempfile::tempdir().unwrap();
        let m = dir.path().join("Cargo.toml");
        std::fs::write(&m, "[package]\nname='x'\n[dependencies]\na='1'\n[dev-dependencies]\nd='2'\n").unwrap();
        let src = "source = \"registry+https://github.com/rust-lang/crates.io-index\"";
        let text = format!(
            "version = 4\n[[package]]\nname='x'\nversion='0.1.0'\ndependencies=['a','d']\n[[package]]\nname='a'\nversion='1.0.0'\n{src}\ndependencies=['b 3.0.0']\n[[package]]\nname='b'\nversion='3.0.0'\n{src}\n[[package]]\nname='b'\nversion='2.0.0'\n{src}\n[[package]]\nname='d'\nversion='2.0.0'\n{src}\ndependencies=['b 2.0.0']\n"
        );
        let p = cargo(&text, &[m]).unwrap();
        check(&p, "a", "1.0.0", true, false);
        check(&p, "d", "2.0.0", true, true);
        assert!(p.iter().any(|x| x.name == "b" && x.version == "3.0.0" && !x.dev));
        assert!(p.iter().any(|x| x.name == "b" && x.version == "2.0.0" && x.dev));
        assert_eq!(p.len(), 4);
    }

    #[test]
    fn python() {
        let dir = tempfile::tempdir().unwrap();
        let m = dir.path().join("pyproject.toml");
        std::fs::write(&m, "[project]\nname='x'\ndependencies=['Flask>=2']\n[dependency-groups]\ndev=['pytest']\n").unwrap();
        let uv = "version=1\n[[package]]\nname='x'\nversion='0.1.0'\nsource={virtual='.'}\n[[package]]\nname='flask'\nversion='2.0.0'\nsource={registry='https://pypi.org/simple'}\ndependencies=[{name='jinja2'}]\n[[package]]\nname='jinja2'\nversion='3.0.0'\nsource={registry='https://pypi.org/simple'}\n[[package]]\nname='pytest'\nversion='8.0.0'\nsource={registry='https://pypi.org/simple'}\n";
        let p = python_lock(uv, &[m]).unwrap();
        check(&p, "flask", "2.0.0", true, false);
        check(&p, "jinja2", "3.0.0", false, false);
        check(&p, "pytest", "8.0.0", true, true);
        assert_eq!(p.len(), 3);

        let (p, loose) = requirements(
            "# c\nDjango==3.2.0 ; python_version > '3'\nrequests[socks] == 2.0.0\npyyaml>=5\n-r other.txt\nurllib3==1.26.0 \\\n    --hash=sha256:aa\n",
            "requirements.txt",
        );
        check(&p, "django", "3.2.0", true, false);
        check(&p, "requests", "2.0.0", true, false);
        check(&p, "urllib3", "1.26.0", true, false);
        assert_eq!((p.len(), loose), (3, 1));
    }

    #[test]
    fn go_ruby_php_gradle_nuget() {
        let p = go_mod("module x\n\ngo 1.22\n\nrequire github.com/a/b v1.2.3\nrequire (\n\tgolang.org/x/net v0.1.0 // indirect\n)\n");
        check(&p, "github.com/a/b", "1.2.3", true, false);
        check(&p, "golang.org/x/net", "0.1.0", false, false);

        let p =
            gemfile("GEM\n  remote: https://rubygems.org/\n  specs:\n    rails (5.0.0)\n      rack (>= 2)\n    rack (2.0.1)\n\nDEPENDENCIES\n  rails (~> 5)\n");
        check(&p, "rails", "5.0.0", true, false);
        check(&p, "rack", "2.0.1", false, false);

        let p = composer(r#"{"packages":[{"name":"monolog/monolog","version":"1.11.0"}],"packages-dev":[{"name":"phpunit/phpunit","version":"v9.0.0"}]}"#, &[])
            .unwrap();
        check(&p, "monolog/monolog", "1.11.0", false, false);
        check(&p, "phpunit/phpunit", "9.0.0", false, true);

        let p = gradle("# c\norg.a:b:1.0=runtimeClasspath,testRuntimeClasspath\norg.t:t:2.0=testRuntimeClasspath\nempty=annotationProcessor\n", &[]);
        check(&p, "org.a:b", "1.0", false, false);
        check(&p, "org.t:t", "2.0", false, true);
        assert_eq!(p.len(), 2);

        let p = nuget(r#"{"version":1,"dependencies":{"net8.0":{"A.B":{"type":"Direct","resolved":"1.0.0"},"C":{"type":"Transitive","resolved":"2.0.0"}}}}"#)
            .unwrap();
        check(&p, "A.B", "1.0.0", true, false);
        check(&p, "C", "2.0.0", false, false);
    }
}
