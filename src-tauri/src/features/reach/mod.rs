//! Whether the code that imports a vulnerable package names one of the functions the advisory says are
//! affected. Only Go and RustSec advisories list those functions reliably.
//!
//! This is a search by name in the files that import the package: a hit is strong evidence, no hit is weaker
//! evidence, as a call can also go through another package or a renamed import.
use crate::shared::model::*;
use regex::Regex;
use std::collections::{BTreeSet, HashMap};
use std::path::PathBuf;

/// Lines kept per advisory.
const MAX_CALLS: usize = 10;

/// Work for one advisory of one package in one folder.
pub struct Job {
    /// `folder|ecosystem|name|advisory`
    pub key: String,
    pub root: PathBuf,
    /// Files that import the package, tests left out.
    pub files: Vec<String>,
    /// (import path a Go file must import, or empty; name to look for)
    pub wanted: Vec<(String, String)>,
}

/// The name to look for in code: the last part of `pkg::Type::method` or `Type.Method`. Go functions that
/// start in lower case cannot be called from outside their package, so they are left out.
pub fn wanted(ecosystem: &str, symbols: &[(String, String)]) -> Vec<(String, String)> {
    let mut out = BTreeSet::new();
    for (path, symbol) in symbols {
        let last = symbol.rsplit("::").next().unwrap_or(symbol).rsplit('.').next().unwrap_or(symbol).trim_end_matches("()");
        if last.is_empty() || !last.chars().all(|c| c.is_alphanumeric() || c == '_') {
            continue;
        }
        if ecosystem == "Go" && !last.starts_with(|c: char| c.is_uppercase()) {
            continue;
        }
        out.insert((path.clone(), last.to_string()));
    }
    out.into_iter().collect()
}

/// The jobs for every imported package with an advisory that names its affected functions.
pub fn jobs(s: &State) -> Vec<Job> {
    let mut out = vec![];
    for f in &s.folders {
        for (key, imports) in &f.scan.imports {
            let files: Vec<String> = imports.iter().filter(|i| !i.test).map(|i| i.path.clone()).collect();
            let Some((eco, name)) = key.split_once('|') else {
                continue;
            };
            if files.is_empty() {
                continue;
            }
            let mut ids: BTreeSet<&String> = BTreeSet::new();
            for p in f.scan.packages.iter().filter(|p| p.ecosystem == eco && p.name == name) {
                ids.extend(s.matches.get(&pkg_key(eco, name, &p.version)).into_iter().flatten());
            }
            for id in ids {
                let Some(v) = s.vulns.get(id) else { continue };
                let symbols: Vec<(String, String)> = v.entry(eco, name).iter().flat_map(|a| a.symbols.clone()).collect();
                let wanted = wanted(eco, &symbols);
                if !wanted.is_empty() {
                    out.push(Job { key: format!("{}|{eco}|{name}|{id}", f.id), root: PathBuf::from(&f.path), files: files.clone(), wanted });
                }
            }
        }
    }
    out
}

/// Lines of `text` that name one of the wanted functions. Comment lines are skipped.
pub fn find(text: &str, wanted: &[(String, String)]) -> Vec<(usize, String)> {
    let mut out = vec![];
    for (path, name) in wanted {
        if !path.is_empty() && !text.contains(&format!("\"{path}\"")) {
            continue;
        }
        let Ok(re) = Regex::new(&format!(r"\b{}\b", regex::escape(name))) else {
            continue;
        };
        for (i, line) in text.lines().enumerate() {
            let code = line.trim_start();
            if code.starts_with("//") || code.starts_with('#') || code.starts_with("/*") || code.starts_with('*') {
                continue;
            }
            if re.is_match(line) {
                out.push((i + 1, name.clone()));
            }
        }
    }
    out.sort();
    out
}

/// Runs the jobs. Each file is read once, however many advisories ask about it.
pub fn run(jobs: Vec<Job>) -> HashMap<String, Reach> {
    let mut texts: HashMap<PathBuf, Option<String>> = HashMap::new();
    let mut out = HashMap::new();
    for job in jobs {
        let mut calls = vec![];
        for file in &job.files {
            let path = job.root.join(file);
            let text = texts.entry(path.clone()).or_insert_with(|| std::fs::read_to_string(&path).ok());
            let Some(text) = text else { continue };
            calls.extend(find(text, &job.wanted).into_iter().map(|(line, symbol)| Call { path: file.clone(), line, symbol }));
        }
        calls.truncate(MAX_CALLS);
        let symbols = job.wanted.iter().map(|(_, n)| n.clone()).collect::<BTreeSet<_>>().into_iter().collect();
        out.insert(job.key, Reach { symbols, calls });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sym(path: &str, s: &str) -> (String, String) {
        (path.into(), s.into())
    }

    #[test]
    fn picks_names_that_code_can_call() {
        let go = [sym("net/http", "Server.ServeConn"), sym("net/http", "serverConn.goAway"), sym("net/http", "Serve")];
        assert_eq!(wanted("Go", &go), [sym("net/http", "Serve"), sym("net/http", "ServeConn")]);
        assert_eq!(wanted("crates.io", &[sym("", "smallvec::SmallVec::insert_many")]), [sym("", "insert_many")]);
        assert!(wanted("npm", &[sym("", "<anonymous>")]).is_empty());
    }

    #[test]
    fn finds_calls_and_skips_comments() {
        let rust =
            "use smallvec::SmallVec;\n// v.insert_many(0, x)\nfn f(v: &mut SmallVec<[u8; 4]>) {\n    v.insert_many(0, [1]);\n}\nfn insert_many_safe() {}\n";
        assert_eq!(find(rust, &[sym("", "insert_many")]), [(4, "insert_many".to_string())]);
        let go = "import \"golang.org/x/net/http2\"\n\nfunc main() { s.ServeConn(c, o) }\n";
        assert_eq!(find(go, &[sym("golang.org/x/net/http2", "ServeConn")]), [(3, "ServeConn".to_string())]);
        assert!(find(go, &[sym("golang.org/x/net/websocket", "ServeConn")]).is_empty(), "the file must import that package");
    }

    #[test]
    fn searches_the_importing_files_of_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.rs"), "use smallvec::SmallVec;\nfn f() { v.insert_many(0, []); }\n").unwrap();
        std::fs::write(dir.path().join("b.rs"), "use smallvec::SmallVec;\n").unwrap();
        let pkg = Installed {
            ecosystem: "crates.io".into(),
            name: "smallvec".into(),
            version: "1.6.0".into(),
            direct: true,
            dev: false,
            lockfile: "Cargo.lock".into(),
            via: vec![],
        };
        let import = |p: &str, test| Import { path: p.into(), line: 1, test };
        let mut s = State::default();
        s.folders.push(Folder {
            id: "f".into(),
            path: dir.path().to_string_lossy().into(),
            scan: Scan {
                packages: vec![pkg],
                imports: [("crates.io|smallvec".to_string(), vec![import("a.rs", false), import("b.rs", false), import("t.rs", true)])].into(),
                ..Default::default()
            },
            ..Default::default()
        });
        s.matches.insert("crates.io|smallvec|1.6.0".into(), vec!["RUSTSEC-1".into(), "RUSTSEC-2".into()]);
        let affected = |symbols: Vec<(String, String)>| Affected { ecosystem: "crates.io".into(), name: "smallvec".into(), symbols, ..Default::default() };
        s.vulns.insert(
            "RUSTSEC-1".into(),
            Vuln { id: "RUSTSEC-1".into(), affected: vec![affected(vec![sym("", "smallvec::SmallVec::insert_many")])], ..Default::default() },
        );
        s.vulns.insert("RUSTSEC-2".into(), Vuln { id: "RUSTSEC-2".into(), affected: vec![affected(vec![])], ..Default::default() });

        let jobs = jobs(&s);
        assert_eq!(jobs.len(), 1, "advisories without functions are not searched");
        assert_eq!(jobs[0].files, ["a.rs", "b.rs"]);
        let reach = run(jobs);
        let r = &reach["f|crates.io|smallvec|RUSTSEC-1"];
        assert_eq!(r.symbols, ["insert_many"]);
        assert_eq!(r.calls, [Call { path: "a.rs".into(), line: 2, symbol: "insert_many".into() }]);
    }
}
