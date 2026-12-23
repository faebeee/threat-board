//! GitHub sign-in and mirrors of GitHub repositories.
//!
//! A monitored repository is cloned into the app's data folder without the contents of old files
//! (`--filter=blob:none`) and brought up to date before each check, so every check that reads a folder works
//! on it unchanged. The token is handed to git through environment variables: it is never written into the
//! mirror's configuration and never appears on a command line.
mod settings;

pub use settings::{settings, settings_due, settings_gaps, settings_risks};

use crate::shared::http::{Res, explain};
use crate::shared::tools;
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

const API: &str = "https://api.github.com";
const WEB: &str = "https://github.com";
/// Client id of the GitHub App used for device sign-in, set when the app is built. Without it, sign-in goes
/// through the gh command line tool or a pasted token.
pub const CLIENT_ID: Option<&str> = option_env!("SITUATION_BOARD_GITHUB_CLIENT_ID");
/// Repositories listed for the picker, at most.
const MAX_REPOS: usize = 1000;

/// A repository the signed-in account can read.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    /// `owner/name`
    pub repo: String,
    pub private: bool,
    pub default_branch: String,
    pub description: String,
    /// When something was last pushed, as an ISO date.
    pub pushed: String,
}

/// What GitHub said when device sign-in started. `device_code` never leaves the backend.
#[derive(Debug, Clone, Deserialize)]
pub struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: i64,
    pub interval: u64,
}

/// One answer while waiting for the user to approve device sign-in.
#[derive(Debug, PartialEq)]
pub enum Poll {
    Pending,
    /// Ask less often: GitHub adds 5 seconds.
    SlowDown,
    Token(String),
    Failed(String),
}

/// Why GitHub refused, in words for the user.
#[derive(Debug, PartialEq)]
pub enum Refusal {
    /// The token was revoked or expired.
    SignedOut,
    Other(String),
}

/// Without a token GitHub still answers for public repositories, 60 times an hour.
fn get(c: &Client, token: &str, url: &str) -> reqwest::RequestBuilder {
    let req = c.get(url).header("Accept", "application/vnd.github+json").header("X-GitHub-Api-Version", "2022-11-28");
    if token.is_empty() { req } else { req.bearer_auth(token) }
}

fn refusal(status: StatusCode, what: &str) -> Refusal {
    match status.as_u16() {
        401 => Refusal::SignedOut,
        403 | 429 => Refusal::Other(format!("GitHub refused {what}: the rate limit may be used up. It is tried again at the next check")),
        404 => Refusal::Other(format!("GitHub does not show {what} to this account. It may have been renamed, deleted or made private")),
        s => Refusal::Other(format!("GitHub answered {what} with status {s}")),
    }
}

/// The login of the account a token belongs to.
pub async fn login(c: &Client, token: &str) -> Result<String, Refusal> {
    let r = get(c, token, &format!("{API}/user")).send().await.map_err(|e| Refusal::Other(format!("GitHub {}", explain(e))))?;
    if !r.status().is_success() {
        return Err(refusal(r.status(), "the account"));
    }
    let v: Value = r.json().await.map_err(|e| Refusal::Other(format!("GitHub {}", explain(e))))?;
    v["login"].as_str().map(str::to_string).ok_or_else(|| Refusal::Other("GitHub sent an account without a login".into()))
}

/// Repositories the account can read, most recently pushed first.
pub async fn repos(c: &Client, token: &str) -> Result<Vec<RepoInfo>, Refusal> {
    let mut out = vec![];
    for page in 1..=MAX_REPOS / 100 {
        let url = format!("{API}/user/repos?per_page=100&sort=pushed&page={page}&affiliation=owner,collaborator,organization_member");
        let r = get(c, token, &url).send().await.map_err(|e| Refusal::Other(format!("GitHub {}", explain(e))))?;
        if !r.status().is_success() {
            return Err(refusal(r.status(), "the list of repositories"));
        }
        let v: Value = r.json().await.map_err(|e| Refusal::Other(format!("GitHub {}", explain(e))))?;
        let list = parse_repos(&v);
        let last = list.len() < 100;
        out.extend(list);
        if last {
            break;
        }
    }
    Ok(out)
}

/// One repository by name, for its default branch and visibility.
pub async fn repo(c: &Client, token: &str, repo: &str) -> Result<RepoInfo, Refusal> {
    let r = get(c, token, &format!("{API}/repos/{repo}")).send().await.map_err(|e| Refusal::Other(format!("GitHub {}", explain(e))))?;
    if !r.status().is_success() {
        return Err(refusal(r.status(), repo));
    }
    let v: Value = r.json().await.map_err(|e| Refusal::Other(format!("GitHub {}", explain(e))))?;
    parse_repo(&v).ok_or_else(|| Refusal::Other(format!("GitHub sent an incomplete answer about {repo}")))
}

fn parse_repo(r: &Value) -> Option<RepoInfo> {
    let text = |x: &Value| x.as_str().unwrap_or_default().to_string();
    Some(RepoInfo {
        repo: r["full_name"].as_str().filter(|n| !n.is_empty())?.to_string(),
        private: r["private"] == true,
        default_branch: text(&r["default_branch"]),
        description: text(&r["description"]),
        pushed: text(&r["pushed_at"]),
    })
}

/// The repositories in GitHub's answer, without archived ones.
pub fn parse_repos(v: &Value) -> Vec<RepoInfo> {
    v.as_array().into_iter().flatten().filter(|r| r["archived"] != true).filter_map(parse_repo).collect()
}

/// The commit a branch points at, or None when it has not changed since the answer tagged `etag`.
/// Unchanged answers do not count against GitHub's rate limit.
pub async fn head(c: &Client, token: &str, repo: &str, branch: &str, etag: &str) -> Result<Option<(String, String)>, Refusal> {
    let mut req = get(c, token, &format!("{API}/repos/{repo}/commits/{branch}")).header("Accept", "application/vnd.github.sha");
    if !etag.is_empty() {
        req = req.header("If-None-Match", etag);
    }
    let r = req.send().await.map_err(|e| Refusal::Other(format!("GitHub {}", explain(e))))?;
    if r.status() == StatusCode::NOT_MODIFIED {
        return Ok(None);
    }
    if !r.status().is_success() {
        return Err(refusal(r.status(), &format!("{repo} ({branch})")));
    }
    let tag = r.headers().get("etag").and_then(|t| t.to_str().ok()).unwrap_or_default().to_string();
    let sha = r.text().await.map_err(|e| Refusal::Other(format!("GitHub {}", explain(e))))?.trim().to_string();
    Ok(Some((sha, tag)))
}

/// Starts device sign-in. Fails when the app was built without a client id.
pub async fn start_device(c: &Client) -> Res<DeviceCode> {
    let id = CLIENT_ID.ok_or("This build has no GitHub App for signing in. Use the gh tool or a token instead")?;
    let r = c
        .post(format!("{WEB}/login/device/code"))
        .header("Accept", "application/json")
        .json(&serde_json::json!({ "client_id": id }))
        .send()
        .await
        .map_err(explain)?;
    let v: Value = r.error_for_status().map_err(explain)?.json().await.map_err(explain)?;
    serde_json::from_value(v.clone()).map_err(|_| format!("GitHub did not start the sign-in: {}", v["error_description"].as_str().unwrap_or("no reason given")))
}

/// Asks whether the user approved the sign-in yet.
pub async fn poll_device(c: &Client, device_code: &str) -> Poll {
    let Some(id) = CLIENT_ID else {
        return Poll::Failed("This build has no GitHub App for signing in".into());
    };
    let body = serde_json::json!({ "client_id": id, "device_code": device_code, "grant_type": "urn:ietf:params:oauth:grant-type:device_code" });
    let sent = c.post(format!("{WEB}/login/oauth/access_token")).header("Accept", "application/json").json(&body).send().await;
    match sent {
        Ok(r) => match r.json::<Value>().await {
            Ok(v) => parse_poll(&v),
            Err(e) => Poll::Failed(format!("GitHub {}", explain(e))),
        },
        // A dropped connection is not the user's answer; ask again.
        Err(_) => Poll::Pending,
    }
}

/// What GitHub's answer to a device sign-in poll means.
pub fn parse_poll(v: &Value) -> Poll {
    if let Some(t) = v["access_token"].as_str() {
        return Poll::Token(t.to_string());
    }
    match v["error"].as_str() {
        Some("authorization_pending") => Poll::Pending,
        Some("slow_down") => Poll::SlowDown,
        Some("expired_token") => Poll::Failed("The code expired before it was entered. Start again".into()),
        Some("access_denied") => Poll::Failed("The sign-in was cancelled on GitHub".into()),
        _ => Poll::Failed(format!("GitHub refused the sign-in: {}", v["error_description"].as_str().unwrap_or("no reason given"))),
    }
}

/// The token of the gh command line tool, when it is signed in to github.com.
pub fn gh_token() -> Res<String> {
    let home = std::env::temp_dir();
    let out = tools::run_blocking("gh", &["auth", "token", "--hostname", "github.com"], &home, None).map_err(|e| {
        if e.contains("not installed") {
            "The gh tool is not installed".to_string()
        } else {
            "gh is not signed in to github.com. Run gh auth login first".to_string()
        }
    })?;
    let token = String::from_utf8_lossy(&out).trim().to_string();
    if token.is_empty() { Err("gh is not signed in to github.com. Run gh auth login first".into()) } else { Ok(token) }
}

/// Git settings, passed as environment variables, that send the token to github.com only and keep the
/// user's own credential helpers out of it.
/// Without a token only public repositories can be read.
pub fn git_env(token: &str) -> Vec<(String, String)> {
    let mut pairs = vec![("credential.helper".to_string(), String::new())];
    if !token.is_empty() {
        let basic = base64(format!("x-access-token:{token}").as_bytes());
        pairs.push((format!("http.{WEB}/.extraheader"), format!("AUTHORIZATION: basic {basic}")));
    }
    let mut env = vec![("GIT_CONFIG_COUNT".to_string(), pairs.len().to_string())];
    for (i, (k, v)) in pairs.into_iter().enumerate() {
        env.push((format!("GIT_CONFIG_KEY_{i}"), k));
        env.push((format!("GIT_CONFIG_VALUE_{i}"), v));
    }
    env
}

fn base64(bytes: &[u8]) -> String {
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let n = chunk.iter().enumerate().fold(0u32, |n, (i, b)| n | (u32::from(*b) << (16 - 8 * i)));
        for i in 0..4 {
            out.push(if i <= chunk.len() { ABC[(n >> (18 - 6 * i)) as usize & 63] as char } else { '=' });
        }
    }
    out
}

fn git(dir: &Path, args: &[&str], token: &str, input: Option<Vec<u8>>) -> Res<Vec<u8>> {
    let hide = |e: String| {
        if token.is_empty() { e } else { e.replace(token, "…") }
    };
    tools::run_blocking_env("git", args, dir, input, &git_env(token)).map_err(hide)
}

/// Where the mirror of a repository is kept.
pub fn mirror_dir(data: &Path, repo: &str) -> std::path::PathBuf {
    data.join("repos").join(repo.replace('/', "__"))
}

/// Clones the repository, or brings the mirror to the tip of `branch`. Old file contents stay on GitHub
/// until the history asks for them.
pub fn sync(dir: &Path, repo: &str, branch: &str, token: &str) -> Res<()> {
    let url = format!("{WEB}/{repo}.git");
    if !dir.join(".git").is_dir() {
        let parent = dir.parent().ok_or("The mirror has no parent folder")?;
        std::fs::create_dir_all(parent).map_err(|e| format!("The folder for mirrors can't be created: {e}"))?;
        let _ = std::fs::remove_dir_all(dir);
        let target = dir.to_string_lossy();
        git(parent, &["clone", "--quiet", "--filter=blob:none", "--no-tags", "--single-branch", "--branch", branch, &url, &target], token, None)
            .map_err(|e| format!("{repo} could not be cloned: {e}"))?;
        // So a later read of an old file can never reach the user's own credentials.
        git(dir, &["config", "credential.helper", ""], token, None)?;
        return Ok(());
    }
    let refspec = format!("+refs/heads/{branch}:refs/remotes/origin/{branch}");
    git(dir, &["fetch", "--quiet", "--no-tags", "--filter=blob:none", "origin", &refspec], token, None)
        .map_err(|e| format!("{repo} could not be fetched: {e}"))?;
    git(dir, &["reset", "--quiet", "--hard", &format!("origin/{branch}")], token, None).map_err(|e| format!("{repo} could not be updated: {e}"))?;
    Ok(())
}

/// Downloads old file contents in one request, for the history to read.
pub fn prefetch(dir: &Path, blobs: &[String], token: &str) {
    if blobs.is_empty() {
        return;
    }
    let input = blobs.iter().map(|b| format!("{b}\n")).collect::<String>().into_bytes();
    let args = [
        "-c",
        "fetch.negotiationAlgorithm=noop",
        "fetch",
        "--quiet",
        "--no-tags",
        "--no-write-fetch-head",
        "--recurse-submodules=no",
        "--filter=blob:none",
        "--stdin",
        "origin",
    ];
    let _ = git(dir, &args, token, Some(input));
}

/// Link to a file of a repository at the commit that was checked.
pub fn file_url(remote: &crate::shared::model::Remote, path: &str, line: usize) -> String {
    let at = if remote.head.is_empty() { &remote.branch } else { &remote.head };
    let anchor = if line > 0 { format!("#L{line}") } else { String::new() };
    format!("{WEB}/{}/blob/{at}/{path}{anchor}", remote.repo)
}

/// Whether text names a repository as `owner/name`, or as a github.com link.
pub fn repo_name(input: &str) -> Option<String> {
    let t = input.trim().trim_end_matches('/').trim_end_matches(".git");
    let t = t.strip_prefix("https://").or_else(|| t.strip_prefix("http://")).unwrap_or(t);
    let t = t.strip_prefix("github.com/").or_else(|| t.strip_prefix("www.github.com/")).unwrap_or(t);
    let t = t.strip_prefix("git@github.com:").unwrap_or(t);
    let mut parts = t.split('/');
    let (owner, name) = (parts.next()?, parts.next()?);
    let ok = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    (ok(owner) && ok(name) && name != "." && name != "..").then(|| format!("{owner}/{name}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_repositories_and_skips_archived_ones() {
        let v = json!([
            {"full_name": "acme/shop", "private": true, "default_branch": "main", "description": null, "pushed_at": "2026-12-01T10:00:00Z"},
            {"full_name": "acme/old", "archived": true, "default_branch": "master"}
        ]);
        let got = parse_repos(&v);
        assert_eq!(
            got,
            [RepoInfo {
                repo: "acme/shop".into(),
                private: true,
                default_branch: "main".into(),
                description: String::new(),
                pushed: "2026-12-01T10:00:00Z".into()
            }]
        );
    }

    #[test]
    fn reads_device_sign_in_answers() {
        assert_eq!(parse_poll(&json!({"access_token": "t", "token_type": "bearer"})), Poll::Token("t".into()));
        assert_eq!(parse_poll(&json!({"error": "authorization_pending"})), Poll::Pending);
        assert_eq!(parse_poll(&json!({"error": "slow_down", "interval": 10})), Poll::SlowDown);
        assert!(matches!(parse_poll(&json!({"error": "expired_token"})), Poll::Failed(m) if m.contains("expired")));
        assert!(matches!(parse_poll(&json!({"error": "access_denied"})), Poll::Failed(m) if m.contains("cancelled")));
    }

    #[test]
    fn passes_the_token_to_git_only_through_the_environment() {
        let env = git_env("secret");
        let get = |k: &str| env.iter().find(|(a, _)| a == k).map(|(_, b)| b.as_str()).unwrap();
        assert_eq!(get("GIT_CONFIG_COUNT"), "2");
        assert_eq!((get("GIT_CONFIG_KEY_0"), get("GIT_CONFIG_VALUE_0")), ("credential.helper", ""));
        assert_eq!(get("GIT_CONFIG_KEY_1"), "http.https://github.com/.extraheader");
        assert_eq!(get("GIT_CONFIG_VALUE_1"), "AUTHORIZATION: basic eC1hY2Nlc3MtdG9rZW46c2VjcmV0");
        assert_eq!(git_env("").len(), 3, "no header without a token");
        assert_eq!((base64(b"ab"), base64(b"a")), ("YWI=".to_string(), "YQ==".to_string()));
    }

    #[test]
    fn understands_repository_names_and_links() {
        for input in
            ["acme/shop", " https://github.com/acme/shop ", "github.com/acme/shop.git", "git@github.com:acme/shop.git", "https://github.com/acme/shop/"]
        {
            assert_eq!(repo_name(input).as_deref(), Some("acme/shop"), "{input}");
        }
        for input in ["acme", "acme/", "a b/c", "acme/..", ""] {
            assert_eq!(repo_name(input), None, "{input}");
        }
    }

    #[test]
    fn links_files_at_the_checked_commit() {
        let r = crate::shared::model::Remote { repo: "acme/shop".into(), branch: "main".into(), head: "abc".into(), ..Default::default() };
        assert_eq!(file_url(&r, "src/a.ts", 12), "https://github.com/acme/shop/blob/abc/src/a.ts#L12");
        assert_eq!(
            file_url(&crate::shared::model::Remote { head: String::new(), ..r }, "package.json", 0),
            "https://github.com/acme/shop/blob/main/package.json"
        );
    }

    #[test]
    fn keeps_mirrors_apart() {
        assert_eq!(mirror_dir(Path::new("/data"), "acme/shop"), Path::new("/data/repos/acme__shop"));
    }

    /// Clones a public repository the way a monitored one is mirrored, then reads an old lockfile with one
    /// prefetch. Needs network access and git.
    #[test]
    #[ignore = "needs network access"]
    fn live_mirrors_a_public_repository() {
        let data = tempfile::tempdir().unwrap();
        let dir = mirror_dir(data.path(), "octocat/Hello-World");
        sync(&dir, "octocat/Hello-World", "master", "").unwrap();
        assert!(dir.join("README").is_file());
        sync(&dir, "octocat/Hello-World", "master", "").unwrap();
        let helper = tools::run_blocking("git", &["config", "--local", "credential.helper"], &dir, None).unwrap();
        assert_eq!(String::from_utf8_lossy(&helper).trim(), "");
    }

    /// A blobless mirror reads hundreds of old lockfiles after a single prefetch.
    #[test]
    #[ignore = "needs network access"]
    fn live_reads_the_history_of_a_mirror() {
        let data = tempfile::tempdir().unwrap();
        let dir = mirror_dir(data.path(), "BurntSushi/ripgrep");
        sync(&dir, "BurntSushi/ripgrep", "master", "").unwrap();
        let scan = crate::features::projects::scan(&dir).unwrap();
        let started = std::time::Instant::now();
        let fetched = std::cell::Cell::new(0);
        let h = crate::features::history::refresh(&dir, &scan.lockfiles, None, &|b| {
            fetched.set(b.len());
            prefetch(&dir, b, "");
        })
        .unwrap();
        println!("{} blobs, {} changes, {} packages in {:?}", fetched.get(), h.commits, h.spans.len(), started.elapsed());
        assert!(h.error.is_none() && h.commits > 50 && h.spans.len() > 50);
    }
}
