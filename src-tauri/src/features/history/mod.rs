//! What the lockfiles of a folder held in the past, read from its git history, so that "did we ever
//! install the bad version?" has an answer after a package turns out to be malicious.
//!
//! Only the local repository is read: the first-parent history of the checked-out branch.
mod exposure;

pub use exposure::risks as exposure_risks;

use crate::features::projects;
use crate::shared::model::*;
use crate::shared::naming::normal_name;
use crate::shared::{tools, version};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;

/// Changes read per lockfile, newest first. Older ones rarely matter for an incident.
const MAX_CHANGES: usize = 400;
const DELETED: &str = "0000000000000000000000000000000000000000";

fn git(root: &Path, args: &[&str], input: Option<Vec<u8>>) -> Result<Vec<u8>, String> {
    tools::run_blocking("git", args, root, input)
}

fn line(bytes: Vec<u8>) -> String {
    String::from_utf8_lossy(&bytes).trim().to_string()
}

/// Identifies what a history was built from: the commit and the set of lockfiles.
pub fn key(root: &Path, lockfiles: &[Lockfile]) -> Result<String, String> {
    let head = git(root, &["rev-parse", "HEAD"], None)
        .map(line)
        .map_err(|_| "Not in a git repository with commits, so only the current lockfiles are known".to_string())?;
    Ok(std::iter::once(head).chain(lockfiles.iter().map(|l| l.path.clone())).collect::<Vec<_>>().join("|"))
}

/// Called with the blobs the history is about to read, so a mirror can download them in one go.
pub type Prefetch<'a> = &'a dyn Fn(&[String]);

/// Returns a new history when HEAD or the lockfiles changed since `previous` was built.
pub fn refresh(root: &Path, lockfiles: &[Lockfile], previous: Option<&History>, prefetch: Prefetch) -> Option<History> {
    match key(root, lockfiles) {
        Ok(k) if previous.is_some_and(|p| p.key == k) => None,
        Ok(k) => Some(build(root, lockfiles, k, prefetch)),
        Err(e) if previous.is_some_and(|p| p.error.as_ref() == Some(&e)) => None,
        Err(e) => Some(History { error: Some(e), built: now(), ..Default::default() }),
    }
}

fn build(root: &Path, lockfiles: &[Lockfile], key: String, prefetch: Prefetch) -> History {
    let prefix = git(root, &["rev-parse", "--show-prefix"], None).map(line).unwrap_or_default();
    let mut out = History { key, built: now(), ..Default::default() };
    let mut logs = vec![];
    let mut blobs = HashSet::new();
    for l in lockfiles {
        let path = format!("{prefix}{}", l.path);
        let limit = format!("-n{MAX_CHANGES}");
        let args = ["log", "--first-parent", "-m", "--raw", "--no-abbrev", "--no-renames", "--format=@%ct", &limit, "HEAD", "--", &path];
        let Ok(log) = git(root, &args, None) else {
            continue;
        };
        let changes = parse_log(&String::from_utf8_lossy(&log));
        blobs.extend(changes.iter().map(|(_, b)| b.clone()).filter(|b| b != DELETED));
        logs.push((l, changes));
    }
    prefetch(&blobs.iter().cloned().collect::<Vec<_>>());
    let contents = cat(root, blobs);
    for (lock, changes) in logs {
        out.commits += changes.len();
        if let Some((first, _)) = changes.first() {
            out.since = if out.since == 0 { *first } else { out.since.min(*first) };
        }
        let file = lock.path.rsplit('/').next().unwrap_or(&lock.path);
        let states = changes.iter().map(|(at, blob)| {
            let state = if blob == DELETED { Some(Contents::default()) } else { contents.get(blob).and_then(|t| read(file, t)) };
            (*at, state)
        });
        for (name, span) in spans(states, &lock.path) {
            out.spans.entry(format!("{}|{}", lock.ecosystem, normal_name(&lock.ecosystem, &name))).or_default().push(span);
        }
    }
    for list in out.spans.values_mut() {
        list.sort_by(|a, b| (a.from, &a.lockfile).cmp(&(b.from, &b.lockfile)));
    }
    out
}

/// `(commit time, blob of the lockfile after it)`, oldest first.
fn parse_log(log: &str) -> Vec<(i64, String)> {
    let mut out = vec![];
    let mut at = 0;
    for l in log.lines() {
        if let Some(t) = l.strip_prefix('@') {
            at = t.trim().parse().unwrap_or(0);
        } else if l.starts_with(':')
            && let Some(blob) = l.split_whitespace().nth(3)
        {
            out.push((at, blob.to_string()));
        }
    }
    out.reverse();
    out
}

/// Reads many blobs with a single git process.
fn cat(root: &Path, blobs: HashSet<String>) -> HashMap<String, String> {
    if blobs.is_empty() {
        return HashMap::new();
    }
    let input = blobs.iter().map(|b| format!("{b}\n")).collect::<String>().into_bytes();
    let Ok(raw) = git(root, &["cat-file", "--batch"], Some(input)) else {
        return HashMap::new();
    };
    parse_batch(&raw)
}

/// Splits the output of `git cat-file --batch`: a header line, then exactly that many bytes.
fn parse_batch(raw: &[u8]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let mut i = 0;
    while let Some(end) = raw[i..].iter().position(|b| *b == b'\n').map(|p| i + p) {
        let header = String::from_utf8_lossy(&raw[i..end]).into_owned();
        let mut parts = header.split_whitespace();
        let (Some(id), Some(_), Some(size)) = (parts.next(), parts.next(), parts.next().and_then(|s| s.parse::<usize>().ok())) else {
            i = end + 1; // `<id> missing`
            continue;
        };
        let start = end + 1;
        let Some(body) = raw.get(start..start + size) else {
            break;
        };
        out.insert(id.to_string(), String::from_utf8_lossy(body).into_owned());
        i = start + size + 1;
    }
    out
}

#[derive(Default)]
struct Contents {
    /// (name, version)
    packages: HashSet<(String, String)>,
    /// `name@version` that run a script on install
    scripts: HashSet<String>,
}

fn read(file: &str, text: &str) -> Option<Contents> {
    let parsed = projects::parse_text(file, text, &[]).ok()?;
    let npm = matches!(file, "package-lock.json" | "npm-shrinkwrap.json");
    Some(Contents {
        packages: parsed.packages.into_iter().map(|p| (p.name, p.version)).collect(),
        scripts: if npm { projects::flagged_in_text(text) } else { HashSet::new() },
    })
}

/// Turns the successive states of one lockfile into spans. A state that could not be read changes nothing.
fn spans(states: impl Iterator<Item = (i64, Option<Contents>)>, lockfile: &str) -> Vec<(String, Span)> {
    let mut open: HashMap<(String, String), Span> = HashMap::new();
    let mut out = vec![];
    for (at, state) in states {
        let Some(state) = state else { continue };
        let gone: Vec<_> = open.keys().filter(|k| !state.packages.contains(*k)).cloned().collect();
        for k in gone {
            let mut span = open.remove(&k).unwrap();
            span.until = at;
            out.push((k.0, span));
        }
        for (name, version) in &state.packages {
            let script = state.scripts.contains(&format!("{name}@{version}"));
            let span = open.entry((name.clone(), version.clone())).or_insert_with(|| Span {
                version: version.clone(),
                lockfile: lockfile.into(),
                from: at,
                ..Default::default()
            });
            span.script |= script;
        }
    }
    out.extend(open.into_iter().map(|((name, _), span)| (name, span)));
    out
}

// ---------------------------------------------------------------- questions

/// What to look for: a package, optionally some of its versions and a time window.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Query {
    pub name: String,
    /// Empty for any.
    pub ecosystem: String,
    /// Empty for any version, `1.2.3, 1.2.4`, or a range such as `>= 1.0, < 1.4.2`.
    pub versions: String,
    pub from: Option<i64>,
    pub to: Option<i64>,
}

/// One time a matching version was in a lockfile.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub folder_id: String,
    pub ecosystem: String,
    pub name: String,
    pub version: String,
    pub lockfile: String,
    /// Commit time it arrived; 0 when the change is not committed yet.
    pub from: i64,
    /// Commit time it left; 0 while it is still in the lockfile.
    pub until: i64,
    pub script: bool,
}

/// How far back each folder could be searched.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Searched {
    pub folder_id: String,
    pub commits: usize,
    pub since: i64,
    pub error: Option<String>,
}

/// The answer to "did we ever install this?": every match, and how far back each project was searched.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    pub hits: Vec<Hit>,
    pub searched: Vec<Searched>,
}

/// Does `version` match what the user typed: nothing, a list of versions or a range.
pub fn matches(version: &str, spec: &str) -> bool {
    let spec = spec.trim();
    if spec.is_empty() {
        return true;
    }
    if spec.contains(['<', '>', '=']) {
        return version::in_range(version, spec);
    }
    spec.split([',', ' ']).filter(|v| !v.is_empty()).any(|v| version::compare(version, v).is_eq())
}

/// Names as people type them: case does not matter in a search.
fn same(ecosystem: &str, a: &str, b: &str) -> bool {
    normal_name(ecosystem, a).to_lowercase() == normal_name(ecosystem, b).to_lowercase()
}

/// Every time a matching version was in a lockfile of a monitored folder, including uncommitted changes.
pub fn lookup(s: &State, q: &Query) -> Answer {
    let wanted = q.name.trim();
    let mut hits = vec![];
    let mut searched = vec![];
    for f in &s.folders {
        let h = s.history.get(&f.id);
        searched.push(Searched {
            folder_id: f.id.clone(),
            commits: h.map_or(0, |h| h.commits),
            since: h.map_or(0, |h| h.since),
            error: h.and_then(|h| h.error.clone()),
        });
        let current: HashSet<(&str, &str, &str)> = f.scan.packages.iter().map(|p| (p.lockfile.as_str(), p.ecosystem.as_str(), p.version.as_str())).collect();
        let mut seen_now: HashSet<(String, String)> = HashSet::new();
        for (key, spans) in h.map(|h| &h.spans).into_iter().flatten() {
            let Some((eco, name)) = key.split_once('|') else {
                continue;
            };
            if !same(eco, name, wanted) || !(q.ecosystem.is_empty() || q.ecosystem == eco) {
                continue;
            }
            for span in spans.iter().filter(|x| matches(&x.version, &q.versions)) {
                // Present at HEAD but gone from the working tree: removed in a change not committed yet.
                let until = if span.until == 0 && !current.contains(&(&span.lockfile, eco, &span.version)) { f.last_scan } else { span.until };
                if until == 0 {
                    seen_now.insert((span.lockfile.clone(), span.version.clone()));
                }
                hits.push(Hit {
                    folder_id: f.id.clone(),
                    ecosystem: eco.into(),
                    name: name.into(),
                    version: span.version.clone(),
                    lockfile: span.lockfile.clone(),
                    from: span.from,
                    until,
                    script: span.script,
                });
            }
        }
        // Installed now but not in any commit yet.
        for p in &f.scan.packages {
            let ok = same(&p.ecosystem, &p.name, wanted)
                && (q.ecosystem.is_empty() || q.ecosystem == p.ecosystem)
                && matches(&p.version, &q.versions)
                && !seen_now.contains(&(p.lockfile.clone(), p.version.clone()));
            if ok && !hits.iter().any(|x: &Hit| x.folder_id == f.id && x.lockfile == p.lockfile && x.version == p.version && x.until == 0) {
                let script = f.scan.threats.scripts.iter().any(|x| x.name == p.name && x.version == p.version);
                hits.push(Hit {
                    folder_id: f.id.clone(),
                    ecosystem: p.ecosystem.clone(),
                    name: normal_name(&p.ecosystem, &p.name),
                    version: p.version.clone(),
                    lockfile: p.lockfile.clone(),
                    from: 0,
                    until: 0,
                    script,
                });
            }
        }
    }
    let now = now();
    hits.retain(|x| {
        let end = if x.until == 0 { now } else { x.until };
        q.to.is_none_or(|t| x.from <= t) && q.from.is_none_or(|f| end >= f)
    });
    hits.sort_by(|a, b| (&a.folder_id, &a.lockfile, a.from).cmp(&(&b.folder_id, &b.lockfile, b.from)));
    Answer { hits, searched }
}

/// Versions in `range` that a folder's lockfiles held earlier but no longer do.
pub fn past<'a>(s: &'a State, folder: &str, ecosystem: &str, name: &str, range: &str) -> Vec<&'a Span> {
    let key = format!("{ecosystem}|{}", normal_name(ecosystem, name));
    let spans = s.history.get(folder).and_then(|h| h.spans.get(&key));
    spans.into_iter().flatten().filter(|x| x.until != 0 && version::in_range(&x.version, range)).collect()
}

/// How long after leaving a lockfile a version is still checked against OSV's malicious package reports.
pub const RECENT_DAYS: i64 = 90;

/// Versions that left a lockfile of any folder since `since` and are not installed there now.
pub fn recently_gone(s: &State, since: i64) -> Vec<(String, String, String)> {
    let mut out = std::collections::BTreeSet::new();
    for f in &s.folders {
        let Some(h) = s.history.get(&f.id) else {
            continue;
        };
        let now: HashSet<String> = f.scan.packages.iter().map(|p| pkg_key(&p.ecosystem, &normal_name(&p.ecosystem, &p.name), &p.version)).collect();
        for (key, spans) in &h.spans {
            let Some((eco, name)) = key.split_once('|') else {
                continue;
            };
            for span in spans.iter().filter(|x| x.until >= since) {
                if !now.contains(&pkg_key(eco, name, &span.version)) {
                    out.insert((eco.to_string(), name.to_string(), span.version.clone()));
                }
            }
        }
    }
    out.into_iter().collect()
}

/// Spans of a folder for one exact version that has ended.
pub fn ended<'a>(s: &'a State, folder: &str, ecosystem: &str, name: &str, version: &str) -> Vec<&'a Span> {
    let spans = s.history.get(folder).and_then(|h| h.spans.get(&format!("{ecosystem}|{name}")));
    spans.into_iter().flatten().filter(|x| x.until != 0 && x.version == version).collect()
}

/// Keeps only OSV's malicious package reports (`MAL-` ids) of each removed version.
pub fn malicious_only(matches: HashMap<String, Vec<(String, String)>>) -> HashMap<String, Vec<String>> {
    matches
        .into_iter()
        .map(|(k, ids)| (k, ids.into_iter().map(|(id, _)| id).filter(|id| id.starts_with("MAL-")).collect::<Vec<_>>()))
        .filter(|(_, ids)| !ids.is_empty())
        .collect()
}

/// Report ids among `found` whose details are not stored yet.
pub fn missing_reports(s: &State, found: &HashMap<String, Vec<String>>) -> Vec<String> {
    let mut ids: Vec<String> = found.values().flatten().filter(|id| !s.past_vulns.contains_key(*id)).cloned().collect::<HashSet<_>>().into_iter().collect();
    ids.sort();
    ids
}

/// Stores which removed versions are reported as malicious, with the reports, and forgets reports no longer
/// needed. True if the matches changed.
pub fn apply_past(s: &mut State, found: HashMap<String, Vec<String>>, details: Vec<Vuln>) -> bool {
    s.past_vulns.extend(details.into_iter().map(|v| (v.id.clone(), v)));
    let wanted: HashSet<&String> = found.values().flatten().collect();
    s.past_vulns.retain(|id, _| wanted.contains(id));
    let changed = s.past_matches != found;
    s.past_matches = found;
    changed
}

#[cfg(test)]
mod tests {
    use super::*;

    fn contents(pkgs: &[(&str, &str)], scripts: &[&str]) -> Option<Contents> {
        Some(Contents {
            packages: pkgs.iter().map(|(n, v)| (n.to_string(), v.to_string())).collect(),
            scripts: scripts.iter().map(|s| s.to_string()).collect(),
        })
    }

    #[test]
    fn lists_versions_that_left_recently() {
        let span = |v: &str, until| Span { version: v.into(), lockfile: "l".into(), from: 1, until, script: false };
        let mut s = State::default();
        let now = Installed { ecosystem: "npm".into(), name: "a".into(), version: "3".into(), direct: true, dev: false, lockfile: "l".into(), via: vec![] };
        s.folders.push(Folder { id: "f".into(), scan: Scan { packages: vec![now], ..Default::default() }, ..Default::default() });
        let spans = vec![span("1", 50), span("2", 500), span("3", 600), span("4", 0)];
        s.history.insert("f".into(), History { spans: [("npm|a".to_string(), spans)].into(), ..Default::default() });
        // 1 left too long ago, 3 came back and is installed, 4 never left.
        assert_eq!(recently_gone(&s, 100), [("npm".to_string(), "a".to_string(), "2".to_string())]);
        assert_eq!(ended(&s, "f", "npm", "a", "2").len(), 1);
        assert!(ended(&s, "f", "npm", "a", "4").is_empty());
    }

    #[test]
    fn reads_git_output() {
        let log = "@300\n\n:100644 100644 aaa bbb M\tpackage-lock.json\n@100\n\n:000000 100644 0000 aaa A\tpackage-lock.json\n";
        assert_eq!(parse_log(log), [(100, "aaa".to_string()), (300, "bbb".to_string())]);
        let batch = b"aaa blob 5\nhello\nccc missing\nbbb blob 2\nhi\n";
        let blobs = parse_batch(batch);
        assert_eq!((blobs["aaa"].as_str(), blobs["bbb"].as_str(), blobs.len()), ("hello", "hi", 2));
    }

    #[test]
    fn turns_states_into_spans() {
        let states = vec![
            (100, contents(&[("a", "1"), ("b", "1")], &[])),
            (200, None), // unreadable: nothing changes
            (300, contents(&[("a", "2"), ("b", "1")], &["a@2"])),
            (400, contents(&[("b", "1")], &[])),
        ];
        let mut got = spans(states.into_iter(), "package-lock.json");
        got.sort_by(|x, y| (&x.0, &x.1.version).cmp(&(&y.0, &y.1.version)));
        let short: Vec<_> = got.iter().map(|(n, s)| (n.as_str(), s.version.as_str(), s.from, s.until, s.script)).collect();
        assert_eq!(short, [("a", "1", 100, 300, false), ("a", "2", 300, 400, true), ("b", "1", 100, 0, false)]);
    }

    #[test]
    fn matches_versions_as_typed() {
        assert!(matches("1.2.3", ""));
        assert!(matches("1.2.3", "1.2.4, 1.2.3"));
        assert!(!matches("1.2.3", "1.2.4"));
        assert!(matches("1.3.0", ">= 1.0, < 1.4.2"));
        assert!(!matches("1.5.0", ">= 1.0, < 1.4.2"));
    }

    fn state() -> State {
        let span = |v: &str, from, until| Span { version: v.into(), lockfile: "package-lock.json".into(), from, until, script: false };
        let history = History {
            spans: [("npm|evil".to_string(), vec![span("1.0.0", 100, 200), span("1.1.0", 200, 0)])].into(),
            commits: 2,
            since: 100,
            ..Default::default()
        };
        let pkg = Installed {
            ecosystem: "npm".into(),
            name: "evil".into(),
            version: "1.1.0".into(),
            direct: true,
            dev: false,
            lockfile: "package-lock.json".into(),
            via: vec![],
        };
        State {
            folders: vec![Folder { id: "f".into(), last_scan: 500, scan: Scan { packages: vec![pkg], ..Default::default() }, ..Default::default() }],
            history: HashMap::from([("f".to_string(), history)]).into(),
            ..Default::default()
        }
    }

    #[test]
    fn finds_past_and_present_versions_in_a_window() {
        let s = state();
        let q = |versions: &str, from, to| Query { name: "Evil".into(), versions: versions.into(), from, to, ..Default::default() };
        let all = lookup(&s, &q("", None, None));
        assert_eq!(all.hits.iter().map(|h| (h.version.as_str(), h.until)).collect::<Vec<_>>(), [("1.0.0", 200), ("1.1.0", 0)]);
        assert_eq!(all.searched[0].commits, 2);
        assert_eq!(lookup(&s, &q("1.0.0", None, None)).hits.len(), 1);
        assert_eq!(lookup(&s, &q("", Some(250), None)).hits.len(), 1, "1.0.0 left before the window");
        assert_eq!(lookup(&s, &q("", None, Some(150))).hits.len(), 1, "1.1.0 arrived after the window");
        assert!(lookup(&s, &Query { name: "evil".into(), ecosystem: "PyPI".into(), ..Default::default() }).hits.is_empty());
    }

    #[test]
    fn notices_uncommitted_changes() {
        let mut s = state();
        s.folders[0].scan.packages[0].version = "1.2.0".into();
        let hits = lookup(&s, &Query { name: "evil".into(), ..Default::default() }).hits;
        let short: Vec<_> = hits.iter().map(|h| (h.version.as_str(), h.from, h.until)).collect();
        assert_eq!(short, [("1.2.0", 0, 0), ("1.0.0", 100, 200), ("1.1.0", 200, 500)]);
    }

    #[test]
    fn lists_only_versions_that_are_gone() {
        let s = state();
        assert_eq!(past(&s, "f", "npm", "evil", ">= 0").iter().map(|x| x.version.as_str()).collect::<Vec<_>>(), ["1.0.0"]);
        assert!(past(&s, "f", "npm", "evil", "= 2.0.0").is_empty());
    }

    #[test]
    #[ignore = "reads this repository; prints how long that takes"]
    fn live_reads_this_repository() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let scan = crate::features::projects::scan(root).unwrap();
        let started = std::time::Instant::now();
        let h = refresh(root, &scan.lockfiles, None, &|_| {}).unwrap();
        println!("{} changes, {} packages, {:?}", h.commits, h.spans.len(), started.elapsed());
        assert!(h.error.is_none());
    }

    #[test]
    fn reads_a_real_repository() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let run = |args: &[&str]| git(root, args, None).unwrap();
        run(&["init", "-q"]);
        let lock = |v: &str| {
            format!(
                r#"{{"lockfileVersion":3,"packages":{{"":{{"dependencies":{{"evil":"*"}}}},"node_modules/evil":{{"version":"{v}","hasInstallScript":true}}}}}}"#
            )
        };
        for v in ["1.0.0", "1.1.0"] {
            std::fs::write(root.join("package-lock.json"), lock(v)).unwrap();
            run(&["add", "."]);
            run(&["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", v]);
        }
        let locks = [Lockfile { path: "package-lock.json".into(), ecosystem: "npm".into(), package_count: 1, warning: None }];
        let h = refresh(root, &locks, None, &|_| {}).unwrap();
        assert_eq!(h.commits, 2);
        let spans = &h.spans["npm|evil"];
        assert_eq!(spans.iter().map(|s| (s.version.as_str(), s.until == 0, s.script)).collect::<Vec<_>>(), [("1.0.0", false, true), ("1.1.0", true, true)]);
        assert!(refresh(root, &locks, Some(&h), &|_| {}).is_none(), "nothing changed");
    }

    #[test]
    fn keeps_malicious_reports_of_removed_versions() {
        let matches = HashMap::from([
            ("npm|a|1".to_string(), vec![("MAL-1".to_string(), String::new()), ("GHSA-1".to_string(), String::new())]),
            ("npm|b|1".to_string(), vec![("GHSA-2".to_string(), String::new())]),
        ]);
        let found = malicious_only(matches);
        assert_eq!(found, HashMap::from([("npm|a|1".to_string(), vec!["MAL-1".to_string()])]));
        let mut s = State::default();
        s.past_vulns.insert("MAL-OLD".into(), Vuln::default());
        assert_eq!(missing_reports(&s, &found), ["MAL-1"]);
        assert!(apply_past(&mut s, found.clone(), vec![Vuln { id: "MAL-1".into(), ..Default::default() }]));
        assert_eq!(s.past_vulns.keys().collect::<Vec<_>>(), ["MAL-1"]);
        assert!(!apply_past(&mut s, found, vec![]));
    }
}
