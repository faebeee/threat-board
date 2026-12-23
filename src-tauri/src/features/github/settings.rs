//! What the settings of a project's GitHub repository leave open (README "Repository settings"): unprotected
//! branches, tokens that may write, deploy keys, outside collaborators. Only read, once a day, and only when the
//! user turned it on. Settings the sign-in may not read are listed, so that silence is not taken for safety.
use super::{API, get, repo_name};
use crate::shared::findings::AddRisk;
use crate::shared::model::*;
use crate::shared::text::plural;
use reqwest::Client;
use serde_json::Value;

const DAY: i64 = 86_400;
/// Days without use after which a deploy key counts as forgotten.
const STALE_KEY: i64 = 365;

/// The repository of a folder: the mirrored one, or its origin on github.com.
fn repo_of(f: &Folder) -> Option<String> {
    f.remote.as_ref().map(|r| r.repo.clone()).or_else(|| repo_name(&f.scan.threats.repo))
}

/// The repositories whose settings should be read now: (folder id, `owner/name`). Forgets removed folders.
pub fn settings_due(s: &mut State, now: i64, manual: bool) -> Vec<(String, String)> {
    let ids: Vec<String> = s.folders.iter().map(|f| f.id.clone()).collect();
    s.repo_settings.retain(|id, _| ids.contains(id));
    if s.github.is_none() {
        return vec![];
    }
    let fresh = |id: &str, repo: &str| s.repo_settings.get(id).is_some_and(|r| r.repo == repo && r.error.is_none() && now - r.checked < DAY);
    let on = s.folders.iter().filter(|f| s.checks(f, Check::RepoSettings));
    on.filter_map(|f| Some((f.id.clone(), repo_of(f)?))).filter(|(id, repo)| manual || !fresh(id, repo)).collect()
}

/// GitHub's answer to one question.
enum Reply {
    Ok(Value),
    /// The sign-in may not see it.
    Refused,
    /// There is none, in GitHub's words.
    None(String),
    Failed(String),
}

async fn ask(c: &Client, token: &str, path: &str) -> Reply {
    let r = match get(c, token, &format!("{API}/repos/{path}")).send().await {
        Ok(r) => r,
        Err(e) => return Reply::Failed(crate::shared::http::explain(e)),
    };
    let status = r.status().as_u16();
    let limited = r.headers().get("x-ratelimit-remaining").is_some_and(|v| v == "0");
    let body: Value = r.json().await.unwrap_or_default();
    match status {
        200 => Reply::Ok(body),
        403 | 429 if limited => Reply::Failed("used up its rate limit".into()),
        401 | 403 => Reply::Refused,
        404 => Reply::None(body["message"].as_str().unwrap_or_default().to_string()),
        s => Reply::Failed(format!("answered with status {s}")),
    }
}

/// What GitHub answered about one repository. None for what could not be read.
#[derive(Default)]
struct Facts {
    repo: Value,
    /// The branch, with whether it is protected.
    branch: Option<Value>,
    /// Active rules of the rulesets on the default branch.
    rules: Option<Value>,
    /// Classic protection; `Null` when there is none.
    protection: Option<Value>,
    workflow: Option<Value>,
    keys: Option<Value>,
    outside: Option<Value>,
}

/// Seconds since 1970 of an ISO time.
fn time(v: &Value) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(v.as_str()?).ok().map(|d| d.timestamp())
}

/// The findings in what GitHub answered, and what could not be read.
fn judge(f: &Facts, now: i64) -> (Vec<(String, String)>, Vec<String>) {
    let mut out: Vec<(String, String)> = vec![];
    let mut unread = vec![];
    let branch = f.repo["default_branch"].as_str().unwrap_or("main").to_string();
    let rules: Vec<&str> = f.rules.iter().flat_map(|r| r.as_array().into_iter().flatten()).filter_map(|r| r["type"].as_str()).collect();
    match &f.branch {
        Some(b) if b["protected"] != true && f.rules.is_some() && rules.is_empty() => out.push(("unprotected".into(), branch)),
        Some(_) if f.rules.is_some() => match &f.protection {
            _ if rules.contains(&"pull_request") => {}
            Some(p) if p["required_pull_request_reviews"].is_null() => out.push(("no-review".into(), branch)),
            Some(_) => {}
            None => unread.push("Required reviews".to_string()),
        },
        _ => unread.push("Branch protection".into()),
    }
    match &f.workflow {
        Some(w) => {
            if w["default_workflow_permissions"] == "write" {
                out.push(("write-token".into(), String::new()));
            }
            if w["can_approve_pull_request_reviews"] == true {
                out.push(("approve".into(), String::new()));
            }
        }
        None => unread.push("Workflow permissions".into()),
    }
    match &f.repo["security_and_analysis"] {
        Value::Object(o) => {
            for (name, rule) in [("secret_scanning", "secret-scanning"), ("secret_scanning_push_protection", "push-protection")] {
                if o.get(name).is_some_and(|x| x["status"] == "disabled") {
                    out.push((rule.into(), String::new()));
                }
            }
        }
        _ => unread.push("Secret scanning".into()),
    }
    match &f.keys {
        Some(keys) => {
            for k in keys.as_array().into_iter().flatten() {
                let title = k["title"].as_str().unwrap_or("without a name").to_string();
                let used = time(&k["last_used"]).or_else(|| time(&k["created_at"]));
                if used.is_some_and(|t| now - t > STALE_KEY * DAY) {
                    out.push(("stale-key".into(), title));
                } else if k["read_only"] == false {
                    out.push(("write-key".into(), title));
                }
            }
        }
        None => unread.push("Deploy keys".into()),
    }
    match &f.outside {
        Some(list) => {
            let names: Vec<&str> =
                list.as_array().into_iter().flatten().filter(|u| u["permissions"]["push"] == true).filter_map(|u| u["login"].as_str()).collect();
            if !names.is_empty() {
                out.push(("outside".into(), names.join(", ")));
            }
        }
        None => unread.push("Outside collaborators".into()),
    }
    (out, unread)
}

/// Reads the settings of one repository.
pub async fn settings(c: &Client, token: &str, repo: &str, now: i64) -> RepoSettings {
    let mut out = RepoSettings { checked: now, repo: repo.into(), ..Default::default() };
    let info = match ask(c, token, repo).await {
        Reply::Ok(v) => v,
        Reply::Refused | Reply::None(_) => {
            out.error = Some("GitHub does not show this repository to your sign-in".into());
            return out;
        }
        Reply::Failed(e) => {
            out.error = Some(format!("GitHub {e}"));
            return out;
        }
    };
    let branch = info["default_branch"].as_str().unwrap_or("main").replace('/', "%2F");
    let path = |p: &str| format!("{repo}/{p}");
    let (b, r, p, w, k, o) = (
        path(&format!("branches/{branch}")),
        path(&format!("rules/branches/{branch}")),
        path(&format!("branches/{branch}/protection")),
        path("actions/permissions/workflow"),
        path("keys?per_page=100"),
        path("collaborators?affiliation=outside&per_page=100"),
    );
    let (b, r, p, w, k, o) = tokio::join!(ask(c, token, &b), ask(c, token, &r), ask(c, token, &p), ask(c, token, &w), ask(c, token, &k), ask(c, token, &o));
    let known = |x: Reply| if let Reply::Ok(v) = x { Some(v) } else { None };
    let facts = Facts {
        repo: info,
        branch: known(b),
        rules: known(r),
        // "Branch not protected" is an answer; "Not Found" means that the sign-in may not ask.
        protection: match p {
            Reply::Ok(v) => Some(v),
            Reply::None(m) if m.contains("not protected") => Some(Value::Null),
            _ => None,
        },
        workflow: known(w),
        keys: known(k),
        outside: known(o),
    };
    (out.issues, out.unread) = judge(&facts, now);
    out
}

/// (severity, title, detail, advice, page under the repository's settings) of a rule.
fn explain(rule: &str, what: &str) -> Option<(&'static str, String, &'static str, &'static str, &'static str)> {
    let r = |severity, title: String, detail, advice, page| Some((severity, title, detail, advice, page));
    match rule {
        "unprotected" => r(
            "moderate",
            format!("Anyone with write access can change {what} directly"),
            "The default branch has no protection: one stolen account or token is enough to change the code that gets deployed, or to rewrite its history.",
            "Add a ruleset for the default branch: require a pull request and block force pushes.",
            "rules",
        ),
        "no-review" => r(
            "low",
            format!("Changes to {what} need no review"),
            "The branch is protected, but a pull request can be merged without a second person looking at it.",
            "Require at least one approval. If you work alone, dismiss this.",
            "rules",
        ),
        "write-token" => r(
            "moderate",
            "Workflows get a token that can write by default".into(),
            "Every workflow without a permissions block can push code and publish releases, so one compromised action can too.",
            "Choose \"Read repository contents and packages permissions\" under Workflow permissions, and grant writes in the workflows that need them.",
            "actions",
        ),
        "approve" => r(
            "low",
            "Workflows can approve pull requests".into(),
            "A workflow can give the approval that a review is meant to be.",
            "Turn off \"Allow GitHub Actions to create and approve pull requests\", unless a release tool needs it.",
            "actions",
        ),
        "secret-scanning" => r(
            "low",
            "GitHub does not look for leaked secrets".into(),
            "Secret scanning is off, so GitHub does not warn you or the provider when a key is pushed.",
            "Turn on secret scanning. It is free for public repositories.",
            "security_analysis",
        ),
        "push-protection" => r(
            "low",
            "Secrets can be pushed".into(),
            "Push protection is off. It stops a push that holds a known kind of key before it is in the history.",
            "Turn on push protection.",
            "security_analysis",
        ),
        "write-key" => r(
            "low",
            format!("A deploy key can write: {what}"),
            "Whoever has the private half of this key can push to the repository. Deploy keys never expire.",
            "Replace it with a read-only key if it only needs to fetch.",
            "keys",
        ),
        "stale-key" => r(
            "moderate",
            format!("A deploy key was not used for over a year: {what}"),
            "A forgotten key still opens the repository, and nobody would notice if it were stolen.",
            "Delete it.",
            "keys",
        ),
        "outside" => r(
            "low",
            format!("People outside your organisation can push: {what}"),
            "They are not covered by your organisation's rules, such as two-factor sign-in, and are easily forgotten when their work ends.",
            "Check that each of them still needs write access.",
            "access",
        ),
        _ => None,
    }
}

/// What the settings of a folder's repository leave open.
pub fn settings_risks(s: &State, f: &Folder, add: &mut AddRisk) {
    let Some(r) = s.repo_settings.get(&f.id).filter(|_| s.checks(f, Check::RepoSettings)) else { return };
    for (rule, what) in &r.issues {
        if let Some((severity, title, detail, advice, page)) = explain(rule, what) {
            add(
                "repo",
                format!("{rule}:{what}"),
                severity,
                title,
                format!("{detail} Repository: {}.", r.repo),
                advice.into(),
                vec![],
                format!("https://github.com/{}/settings/{page}", r.repo),
            );
        }
    }
}

/// What to say in the coverage of `folders` about repository settings that could not be read; None when nothing is
/// missing.
pub fn settings_gaps(s: &State, folders: &[&Folder]) -> Option<String> {
    let on = |id: &str| folders.iter().any(|f| f.id == id && s.checks(f, Check::RepoSettings));
    if !folders.iter().any(|f| on(&f.id)) {
        return Some("Repository settings on GitHub are not checked: branch protection, workflow permissions, deploy keys and collaborators.".into());
    }
    if s.github.is_none() {
        return Some("Repository settings are not checked, as you are not signed in to GitHub.".into());
    }
    let mut missing: Vec<&str> = s.repo_settings.iter().filter(|(id, _)| on(id)).flat_map(|(_, r)| r.unread.iter().map(String::as_str)).collect();
    missing.sort_unstable();
    missing.dedup();
    let n = s.repo_settings.iter().filter(|(id, r)| on(id) && (!r.unread.is_empty() || r.error.is_some())).count();
    (n > 0).then(|| {
        let what = if missing.is_empty() { String::new() } else { format!(" Not readable: {}.", missing.join(", ").to_lowercase()) };
        format!(
            "The settings of {} could not all be read. That needs admin access and a token with read access to Administration.{what}",
            plural(n, "repository", "repositories")
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn names(f: &Facts) -> (Vec<(String, String)>, Vec<String>) {
        judge(f, 1_800_000_000)
    }

    #[test]
    fn judges_an_open_repository() {
        let f = Facts {
            repo: json!({"default_branch": "main", "security_and_analysis": {"secret_scanning": {"status": "disabled"}, "secret_scanning_push_protection": {"status": "enabled"}}}),
            branch: Some(json!({"protected": false})),
            rules: Some(json!([])),
            protection: Some(Value::Null),
            workflow: Some(json!({"default_workflow_permissions": "write", "can_approve_pull_request_reviews": false})),
            keys: Some(json!([
                {"title": "ci", "read_only": false, "created_at": "2026-12-01T00:00:00Z"},
                {"title": "old", "read_only": true, "created_at": "2020-01-01T00:00:00Z", "last_used": null},
                {"title": "fine", "read_only": true, "last_used": "2026-12-01T00:00:00Z", "created_at": "2020-01-01T00:00:00Z"}
            ])),
            outside: Some(json!([{"login": "ann", "permissions": {"push": true}}, {"login": "bob", "permissions": {"push": false}}])),
        };
        let (got, unread) = names(&f);
        let want = [("unprotected", "main"), ("write-token", ""), ("secret-scanning", ""), ("write-key", "ci"), ("stale-key", "old"), ("outside", "ann")];
        assert_eq!(got, want.map(|(a, b)| (a.to_string(), b.to_string())));
        assert!(unread.is_empty() && got.iter().all(|(r, w)| explain(r, w).is_some()));
    }

    #[test]
    fn says_what_it_could_not_read_instead_of_guessing() {
        let (got, unread) = names(&Facts { repo: json!({}), ..Default::default() });
        assert!(got.is_empty());
        assert_eq!(unread, ["Branch protection", "Workflow permissions", "Secret scanning", "Deploy keys", "Outside collaborators"]);
        let protected = |rules: Value, protection: Option<Value>| {
            let f = Facts { repo: json!({}), branch: Some(json!({"protected": true})), rules: Some(rules), protection, ..Default::default() };
            let (got, unread) = names(&f);
            (got.len(), unread[0].clone())
        };
        assert_eq!(protected(json!([{"type": "pull_request"}]), None).0, 0);
        assert_eq!(protected(json!([]), None), (0, "Required reviews".to_string()));
        assert_eq!(protected(json!([]), Some(json!({}))).0, 1);
    }

    #[test]
    fn asks_once_a_day_and_only_when_allowed() {
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.threats.repo = "acme/shop".into();
        let mut s = State { folders: vec![f, Folder { id: "g".into(), ..Default::default() }], ..Default::default() };
        fn all(s: &State) -> Vec<&Folder> {
            s.folders.iter().collect()
        }
        assert!(settings_due(&mut s, 100, true).is_empty() && settings_gaps(&s, &all(&s)).unwrap().contains("not checked"));
        s.settings.repo_settings = true;
        assert!(settings_gaps(&s, &all(&s)).unwrap().contains("not signed in"));
        s.github = Some(GithubAccount::default());
        assert_eq!(settings_due(&mut s, 100, false), [("f".to_string(), "acme/shop".to_string())]);
        let r = RepoSettings { checked: 100, repo: "acme/shop".into(), issues: vec![("write-token".into(), String::new())], ..Default::default() };
        s.repo_settings.insert("f".into(), r);
        assert!(settings_due(&mut s, 200, false).is_empty() && settings_gaps(&s, &all(&s)).is_none());
        let mut got = vec![];
        settings_risks(&s, &s.folders[0], &mut |kind, id, _, _, _, _, _, url| got.push((kind, id, url)));
        assert_eq!(got, [("repo", "write-token:".to_string(), "https://github.com/acme/shop/settings/actions".to_string())]);
    }
}
