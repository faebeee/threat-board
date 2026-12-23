//! Secrets in the git history (README "Secrets in the git history"): a key that was committed and deleted later is
//! still in every clone. Reads what commits added on every branch, each commit once.
use super::{SECRETS, find, lower_first};
use crate::shared::findings::{AddRisk, Place};
use crate::shared::model::*;
use crate::shared::text::day;
use crate::shared::tools;
use std::collections::HashSet;
use std::path::Path;
use std::time::Duration;

/// How long reading one history may take. The newest commits are read first.
const LIMIT: Duration = Duration::from_secs(5 * 60);
/// The most text looked at in one piece.
const MAX_BLOCK: usize = 1_000_000;
/// Generated files, which are large and hold no secrets of their own.
const EXCLUDED: &[&str] = &[
    ":(exclude,glob)**/package-lock.json",
    ":(exclude,glob)**/pnpm-lock.yaml",
    ":(exclude,glob)**/*.lock",
    ":(exclude,glob)**/go.sum",
    ":(exclude,glob)**/*.min.js",
    ":(exclude,glob)**/*.map",
    ":(exclude,glob)**/*.svg",
    ":(exclude,glob)**/node_modules/**",
];

/// Collects the lines commits added, and looks for secrets in each run of them.
#[derive(Default)]
struct Reader {
    commit: String,
    at: i64,
    path: String,
    /// Line number of the next added line, and of the first line in `block`.
    next: usize,
    start: usize,
    block: String,
    found: Vec<PastSecret>,
}

impl Reader {
    fn flush(&mut self) {
        let block = std::mem::take(&mut self.block);
        if block.is_empty() {
            return;
        }
        let mut hits = vec![];
        find(&block, &self.path, &mut hits);
        for mut secret in hits {
            secret.line += self.start.saturating_sub(1);
            self.found.push(PastSecret { secret, commit: self.commit.clone(), at: self.at });
        }
    }

    fn line(&mut self, raw: &[u8]) {
        let text = String::from_utf8_lossy(raw);
        let l = text.trim_end_matches(['\n', '\r']);
        if let Some(added) = l.strip_prefix('+').filter(|_| self.next > 0) {
            if self.block.is_empty() {
                self.start = self.next;
            }
            self.next += 1;
            if self.block.len() + added.len() < MAX_BLOCK {
                self.block.push_str(added);
                self.block.push('\n');
            }
            return;
        }
        if l.starts_with('-') && self.next > 0 {
            return;
        }
        self.flush();
        if let Some(head) = l.strip_prefix('\u{1}') {
            let (commit, at) = head.split_once(' ').unwrap_or((head, ""));
            (self.commit, self.at, self.next) = (commit.into(), at.parse().unwrap_or(0), 0);
        } else if l.starts_with("diff --git ") {
            self.next = 0;
        } else if let Some(path) = l.strip_prefix("+++ ") {
            // With a space in it, git ends the name with a tab.
            let path = path.trim_end_matches('\t').trim_matches('"');
            self.path = path.strip_prefix("b/").unwrap_or(path).into();
        } else if let Some(hunk) = l.strip_prefix("@@ ") {
            let new = hunk.split('+').nth(1).unwrap_or_default();
            self.next = new.split([',', ' ']).next().and_then(|n| n.parse().ok()).unwrap_or(1).max(1);
        }
    }
}

/// The tips of all branches, local and fetched.
fn tips(root: &Path) -> Result<Vec<String>, String> {
    let out = tools::run_blocking("git", &["for-each-ref", "--format=%(objectname)", "refs/heads", "refs/remotes"], root, None)
        .map_err(|_| "Not in a git repository, so there is no history to read".to_string())?;
    let mut tips: Vec<String> = String::from_utf8_lossy(&out).lines().map(str::to_string).collect();
    tips.sort();
    tips.dedup();
    Ok(tips)
}

/// Reads the commits that were not read before. None when nothing changed.
pub fn refresh(root: &Path, previous: Option<&PastSecrets>) -> Option<PastSecrets> {
    let tips = match tips(root) {
        Ok(t) => t,
        Err(e) if previous.is_some_and(|p| p.error.as_ref() == Some(&e)) => return None,
        Err(e) => return Some(PastSecrets { error: Some(e), scanned: now(), ..Default::default() }),
    };
    if previous.is_some_and(|p| p.tips == tips) {
        return None;
    }
    let known = |t: &&String| tools::run_blocking("git", &["cat-file", "-e", &format!("{t}^{{commit}}")], root, None).is_ok();
    let old: Vec<&String> = previous.into_iter().flat_map(|p| &p.tips).filter(known).collect();
    let mut args: Vec<String> = [
        "-c",
        "core.quotePath=false",
        "log",
        "--branches",
        "--remotes",
        "-p",
        "-U0",
        "--no-color",
        "--no-renames",
        "--no-textconv",
        "--no-ext-diff",
        "--diff-filter=AM",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "--relative",
        "--format=%x01%H %ct",
    ]
    .map(String::from)
    .to_vec();
    args.extend(old.iter().map(|t| format!("^{t}")));
    args.extend(["--".to_string(), ".".to_string()]);
    args.extend(EXCLUDED.iter().map(|e| e.to_string()));
    let mut reader = Reader::default();
    let read = tools::lines_blocking("git", &args, root, LIMIT, |l| reader.line(l));
    reader.flush();
    let mut secrets = reader.found;
    secrets.extend(previous.into_iter().flat_map(|p| p.secrets.iter().cloned()));
    // Keep the oldest commit of each: that is when it leaked.
    secrets.sort_by_key(|p| p.at);
    let mut seen = HashSet::new();
    secrets.retain(|p| seen.insert(p.secret.fingerprint.clone()));
    let error = read.err().map(|e| format!("The git history was only read in part: {e}"));
    Some(PastSecrets { tips, scanned: now(), secrets, error })
}

/// One risk per secret that is in the history but no longer in the files.
pub fn risks(s: &State, f: &Folder, add: &mut AddRisk) {
    let current: HashSet<&str> = f.scan.threats.secrets.iter().map(|x| x.fingerprint.as_str()).collect();
    let past = s.past_secrets.get(&f.id).filter(|_| s.checks(f, Check::SecretHistory));
    for p in past.into_iter().flat_map(|p| &p.secrets).filter(|p| !current.contains(p.secret.fingerprint.as_str())) {
        let x = &p.secret;
        let base = SECRETS.iter().find(|r| r.0 == x.rule).map_or("high", |r| r.1);
        let hint = if x.hint.is_empty() { String::new() } else { format!(" ({})", x.hint) };
        let short: String = p.commit.chars().take(10).collect();
        add(
            "secret",
            format!("past:{}", x.fingerprint),
            // It takes a look into the history to find it, but scanners of leaked keys do just that.
            match base {
                _ if x.test => "low",
                "critical" => "high",
                other => other,
            },
            format!("{} in the git history", x.rule),
            format!(
                "Commit {short} of {} added a value that looks like a {}{hint} to {}. It is gone from the files, but everyone with a copy of the repository still has it.",
                day(p.at),
                lower_first(&x.rule),
                x.path
            ),
            "Revoke it at the provider; then it no longer matters who has it. Rewriting the history alone does not help, as copies stay. If you revoked it already, dismiss this.".into(),
            vec![Place { path: x.path.clone(), line: 0 }],
            String::new(),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::fake;
    use super::*;

    fn git(dir: &Path, args: &[&str]) {
        let base = ["-c", "user.name=t", "-c", "user.email=t@t.test", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main"];
        tools::run_blocking("git", &[&base[..], args].concat(), dir, None).unwrap();
    }

    #[test]
    fn finds_deleted_secrets_and_reads_each_commit_once() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert!(refresh(root, None).unwrap().error.unwrap().starts_with("Not in a git repository"));
        git(root, &["init", "-q"]);
        let token = fake("ghp_", 36);
        std::fs::write(root.join("my conf.ts"), format!("a\nb\nconst t = '{token}'\n")).unwrap();
        git(root, &["add", "."]);
        git(root, &["commit", "-qm", "one"]);
        std::fs::write(root.join("my conf.ts"), "a\n").unwrap();
        git(root, &["commit", "-qam", "two"]);
        let first = refresh(root, None).unwrap();
        assert_eq!(first.secrets.len(), 1);
        let s = &first.secrets[0];
        assert_eq!((s.secret.path.as_str(), s.secret.line, s.commit.len(), first.error.as_ref()), ("my conf.ts", 3, 40, None));
        assert!(!serde_json::to_string(&first).unwrap().contains(&token), "the secret itself is never kept");
        assert!(refresh(root, Some(&first)).is_none());

        // A secret on another branch, on top of what was read before.
        git(root, &["checkout", "-qb", "side"]);
        std::fs::write(root.join("k.pem"), format!("-----BEGIN {} KEY-----\nMIIEvQIBADANBgkqhkiG9w0B\n", "PRIVATE")).unwrap();
        git(root, &["add", "."]);
        git(root, &["commit", "-qm", "three"]);
        let second = refresh(root, Some(&first)).unwrap();
        assert_eq!(second.secrets.len(), 2);
    }

    #[test]
    fn reports_only_what_is_gone_from_the_files() {
        let secret = |fp: &str| Secret { rule: "npm token".into(), fingerprint: fp.into(), path: "a".into(), ..Default::default() };
        let past = |fp: &str| PastSecret { secret: secret(fp), commit: "abc".into(), at: 5 };
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.threats.secrets.push(secret("1"));
        let mut s = State::default();
        s.past_secrets.insert("f".into(), PastSecrets { secrets: vec![past("1"), past("2")], ..Default::default() });
        let run = |s: &State| {
            let mut got = vec![];
            risks(s, &f, &mut |_, id, severity, _, _, _, _, _| got.push((id, severity)));
            got
        };
        assert_eq!(run(&s), [("past:2".to_string(), "high")]);
        s.settings.secret_history = false;
        assert!(run(&s).is_empty());
    }
}
