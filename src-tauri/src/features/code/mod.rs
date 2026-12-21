//! Checks the projects' own code for patterns that often lead to vulnerabilities: commands and SQL built from
//! strings, HTML from variables, TLS checks turned off, unsafe deserialization.
//!
//! The app's own rules look at one line at a time, during the folder scan. When Opengrep is installed, it also
//! runs with the community rules from the opengrep-rules repository, which understand the code's structure.
//! Both run on this computer; only the rule pack is downloaded.
use crate::shared::findings::{AddRisk, Place};
use crate::shared::http::{Res, explain};
use crate::shared::model::*;
use crate::shared::text::capitalize;
use regex::Regex;
use reqwest::Client;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::Duration;

const RULES_URL: &str = "https://codeload.github.com/opengrep/opengrep-rules/tar.gz/refs/heads/main";
const RULES_MAX_BYTES: usize = 80_000_000;
/// How often the rule pack is downloaded again.
const RULES_FRESH: i64 = 7 * 86_400;
/// How often Opengrep runs on a folder, unless asked.
pub const SCAN_FRESH: i64 = 86_400;
/// Opengrep is not run again on a manual check for this long.
pub const SCAN_MANUAL_FRESH: i64 = 15 * 60;
/// Folders of the rule pack that are used. The others cover what the app checks already, or infrastructure.
const RULE_DIRS: &[&str] = &["javascript", "typescript", "python", "go", "rust", "java", "kotlin", "ruby", "php", "csharp", "scala", "swift", "c"];
/// Lines longer than this are generated or minified code.
const MAX_LINE: usize = 400;
/// Places listed for one kind of issue in one project.
const MAX_PLACES: usize = 25;
/// A rule that flags more places than this in one project is matching a habit of the code base, not a mistake: it
/// is reported at most as moderate.
const HABIT: usize = 50;
/// Advice for every Opengrep rule; the rule's own message says what it found.
const OPENGREP_ADVICE: &str =
    "Check whether values from outside can reach this code. If they can, change it as the rule describes; if not, dismiss it and say why.";

struct Kind {
    id: &'static str,
    title: &'static str,
    detail: &'static str,
    advice: &'static str,
    cwe: &'static str,
}

const KINDS: &[Kind] = &[
    Kind {
        id: "eval",
        title: "Code run from a string",
        detail: "A string is run as code. If any part of it comes from outside, such as a request, a file or an environment variable, whoever controls it can run their own code.",
        advice: "Replace it with a parser or a lookup table. If it has to stay, make sure only constants can reach it.",
        cwe: "CWE-95",
    },
    Kind {
        id: "shell-built",
        title: "Shell command built from variables",
        detail: "A command line is put together from variables and run by a shell. A value with ; or $( ) in it runs another command.",
        advice: "Pass the program and its arguments as a list (execFile, subprocess.run([...]), exec.Command(name, args...)) so no shell reads them.",
        cwe: "CWE-78",
    },
    Kind {
        id: "shell-true",
        title: "Command run through a shell",
        detail: "The command is handed to a shell, which reads quotes, ; and $( ) in its arguments.",
        advice: "Remove shell=True or shell: true and pass the arguments as a list.",
        cwe: "CWE-78",
    },
    Kind {
        id: "sql-built",
        title: "SQL built from variables",
        detail: "A query is put together from strings. A value with a quote in it can change what the query does.",
        advice: "Use placeholders and pass the values separately, or use the query builder of your database library.",
        cwe: "CWE-89",
    },
    Kind {
        id: "html-from-variable",
        title: "HTML from a variable",
        detail: "A value is written into the page as HTML. If it can hold text from users, it can run script in the page (cross-site scripting).",
        advice: "Set the text instead, let the framework escape it, or clean it with a sanitiser such as DOMPurify first.",
        cwe: "CWE-79",
    },
    Kind {
        id: "tls-off",
        title: "TLS certificate checks turned off",
        detail: "Connections accept any certificate, so anyone on the network path can read and change the traffic.",
        advice: "Remove the setting. For a private certificate authority, add its certificate to the trusted ones instead.",
        cwe: "CWE-295",
    },
    Kind {
        id: "deserialize",
        title: "Unsafe deserialization",
        detail: "Data is turned back into objects with a format that can run code while it loads. Data from outside can take over the process.",
        advice: "Use JSON or another plain data format for anything from outside, and yaml.safe_load for YAML.",
        cwe: "CWE-502",
    },
    Kind {
        id: "request-to-sink",
        title: "Request data passed to a dangerous function",
        detail: "Values from the request go straight into a function that runs code or commands, includes files or rebuilds objects.",
        advice: "Check the value against a fixed list of allowed values, or pass it in a way that is never run.",
        cwe: "CWE-94",
    },
    Kind {
        id: "debug-on",
        title: "Debug mode on",
        detail: "The app runs in debug mode, which shows stack traces and settings to visitors. Flask's debugger also lets them run code.",
        advice: "Read the setting from the environment and keep it off in production.",
        cwe: "CWE-489",
    },
];

const JS: &[&str] = &["js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts", "vue", "svelte"];
const PY: &[&str] = &["py"];
const GO: &[&str] = &["go"];
const RS: &[&str] = &["rs"];
const JVM: &[&str] = &["java", "kt", "scala", "groovy"];
const PHP: &[&str] = &["php"];
const RB: &[&str] = &["rb"];

/// One line rule: kind, severity, file extensions, a path that must match (or ""), the pattern, and a pattern
/// that clears the line (or ""). When the line is unfinished, as in multi-line JSX, the next two lines count too.
type Rule = (&'static str, &'static str, &'static [&'static str], &'static str, &'static str, &'static str);

const RULES: &[Rule] = &[
    ("eval", "moderate", JS, "", r#"(?:^|[^.\w$])eval\s*\(\s*[^\s)'"`]"#, ""),
    ("eval", "moderate", JS, "", r"\bnew\s+Function\s*\(", ""),
    ("eval", "moderate", PY, "", r#"(?:^|[^.\w])(?:eval|exec)\s*\(\s*[^\s)'"]"#, ""),
    ("eval", "moderate", RB, "", r#"(?:^|[^.\w])eval\s*\(?\s*[^\s)'"]"#, ""),
    ("shell-built", "high", JS, "", r#"(?:^|[^.\w$]|\b(?:child_process|childProcess|cp)\.)exec(?:Sync)?\s*\(\s*(?:`[^`]*\$\{|['"][^'"]*['"]\s*\+)"#, ""),
    ("shell-built", "high", PY, "", r#"\bos\.(?:system|popen)\s*\(\s*(?:f['"]|['"][^'"]*['"]\s*(?:%|\+|\.format\b))"#, ""),
    ("shell-built", "high", GO, "", r#"exec\.Command(?:Context)?\s*\((?:\w+\s*,\s*)?"(?:sh|bash|zsh)"\s*,\s*"-c"\s*,\s*[^"\s]"#, ""),
    ("shell-built", "high", RB, "", r#"(?:\b(?:system|exec|spawn)\s*\(?\s*|%x\(|`)[^`\n]*#\{"#, ""),
    ("shell-true", "moderate", JS, "", r"\bshell\s*:\s*true\b", ""),
    ("shell-true", "moderate", PY, "", r"\bsubprocess\.\w+\s*\(.*\bshell\s*=\s*True\b", ""),
    (
        "sql-built",
        "high",
        JS,
        "",
        r#"(?i)\.(?:query|execute|raw)\s*\(\s*(?:`[^`]*\b(?:select|insert|update|delete)\b[^`]*\$\{|['"](?:select|insert|update|delete)\b[^'"]*['"]\s*\+)"#,
        "",
    ),
    ("sql-built", "high", JS, "", r"\$(?:queryRawUnsafe|executeRawUnsafe)\s*\(", ""),
    (
        "sql-built",
        "high",
        PY,
        "",
        r#"(?i)\.(?:execute|executemany|raw)\s*\(\s*(?:f['"][^'"]*\b(?:select|insert|update|delete)\b|['"][^'"]*\b(?:select|insert|update|delete)\b[^'"]*['"]\s*(?:%|\+|\.format\b))"#,
        "",
    ),
    (
        "sql-built",
        "high",
        GO,
        "",
        r#"(?i)\.(?:query|queryrow|exec)(?:context)?\s*\((?:[^()]*,\s*)?(?:fmt\.sprintf\s*\(|"[^"]*\b(?:select|insert|update|delete)\b[^"]*"\s*\+)"#,
        "",
    ),
    ("html-from-variable", "moderate", JS, "", r#"\.(?:innerHTML|outerHTML)\s*=\s*(?:[^\s'"`;]|`[^`]*\$\{)"#, ""),
    ("html-from-variable", "moderate", JS, "", r"\b(?:insertAdjacentHTML|document\.write(?:ln)?)\s*\(", ""),
    // Common and often fine, so only a hint unless Opengrep can follow where the value comes from.
    ("html-from-variable", "low", JS, "", r"\bdangerouslySetInnerHTML\b", r"(?i)dompurify|saniti[sz]e"),
    ("html-from-variable", "low", JS, "", r"\bv-html\s*=", r"(?i)dompurify|saniti[sz]e"),
    ("html-from-variable", "moderate", PY, "", r#"\bmark_safe\s*\(\s*[^\s)'"]"#, ""),
    ("html-from-variable", "moderate", GO, "", r#"\btemplate\.(?:HTML|JS)\s*\(\s*[^\s)"`]"#, ""),
    ("tls-off", "high", JS, "", r#"\brejectUnauthorized\s*:\s*false\b|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0"#, ""),
    ("tls-off", "high", PY, "", r"\bverify\s*=\s*False\b|\bssl\._create_unverified_context\b|\bCERT_NONE\b|\bcheck_hostname\s*=\s*False\b", ""),
    ("tls-off", "high", GO, "", r"\bInsecureSkipVerify\s*:\s*true\b", ""),
    ("tls-off", "high", RS, "", r"\bdanger_accept_invalid_(?:certs|hostnames)\s*\(\s*true\s*\)", ""),
    ("tls-off", "high", RB, "", r"\bVERIFY_NONE\b", ""),
    ("deserialize", "moderate", PY, "", r"\b(?:pickle|cPickle|dill|shelve)\.(?:loads?|open)\s*\(", ""),
    ("deserialize", "moderate", PY, "", r"\byaml\.(?:load|load_all|unsafe_load)\s*\(", r"\bLoader\s*=\s*(?:yaml\.)?C?SafeLoader\b"),
    ("deserialize", "moderate", JVM, "", r"\bnew\s+ObjectInputStream\s*\(", ""),
    ("deserialize", "moderate", RB, "", r"\bMarshal\.load\s*\(|\bYAML\.unsafe_load\b", ""),
    ("deserialize", "moderate", PHP, "", r"\bunserialize\s*\(", r"allowed_classes\s*=>\s*false"),
    (
        "request-to-sink",
        "high",
        PHP,
        "",
        r"\b(?:eval|assert|system|exec|shell_exec|passthru|popen|proc_open|unserialize|include|require)(?:_once)?\s*\(?\s*\$_(?:GET|POST|REQUEST|COOKIE)\b",
        "",
    ),
    ("debug-on", "moderate", PY, r"(?:^|/)settings[^/]*\.py$", r"^\s*DEBUG\s*=\s*True\b", ""),
    ("debug-on", "moderate", PY, "", r"\.run\s*\(.*\bdebug\s*=\s*True\b", ""),
];

struct Compiled {
    rule: &'static Rule,
    path: Option<Regex>,
    pattern: Regex,
    unless: Option<Regex>,
}

static COMPILED: LazyLock<Vec<Compiled>> = LazyLock::new(|| {
    RULES
        .iter()
        .map(|r| Compiled {
            rule: r,
            path: (!r.3.is_empty()).then(|| Regex::new(r.3).unwrap()),
            pattern: Regex::new(r.4).unwrap(),
            unless: (!r.5.is_empty()).then(|| Regex::new(r.5).unwrap()),
        })
        .collect()
});

fn kind(id: &str) -> Option<&'static Kind> {
    KINDS.iter().find(|k| k.id == id)
}

/// What one of the app's own rules says.
fn app_rule(id: &str) -> Option<CodeRule> {
    kind(id).map(|k| CodeRule {
        title: k.title.into(),
        detail: format!("{} ({})", k.detail, k.cwe),
        advice: k.advice.into(),
        url: format!("https://cwe.mitre.org/data/definitions/{}.html", k.cwe.trim_start_matches("CWE-")),
    })
}

fn is_comment(line: &str) -> bool {
    let t = line.trim_start();
    ["//", "#", "*", "/*", "<!--"].iter().any(|c| t.starts_with(c))
}

/// Checks one file with the app's own rules.
pub fn scan_file(text: &str, rel: &str, out: &mut Vec<CodeIssue>) {
    let ext = rel.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
    if rel.contains(".min.") || rel.ends_with(".d.ts") {
        return;
    }
    let rules: Vec<&Compiled> = COMPILED.iter().filter(|c| c.rule.2.contains(&ext.as_str()) && c.path.as_ref().is_none_or(|p| p.is_match(rel))).collect();
    if rules.is_empty() {
        return;
    }
    let test = crate::shared::paths::is_test(rel);
    let lines: Vec<&str> = text.lines().collect();
    for (n, line) in lines.iter().enumerate() {
        if line.len() > MAX_LINE || is_comment(line) {
            continue;
        }
        let mut seen = HashSet::new();
        for c in &rules {
            let open = line.trim_end().ends_with(['{', '(', ',', '=']);
            let cleared = |u: &Regex| lines[n..lines.len().min(n + if open { 3 } else { 1 })].iter().any(|l| u.is_match(l));
            if seen.contains(c.rule.0) || !c.pattern.is_match(line) || c.unless.as_ref().is_some_and(cleared) {
                continue;
            }
            seen.insert(c.rule.0);
            debug_assert!(kind(c.rule.0).is_some(), "every rule has a kind");
            out.push(CodeIssue { rule: c.rule.0.into(), severity: c.rule.1.into(), path: rel.into(), line: n + 1, test });
        }
    }
}

/// Whether Opengrep is installed.
pub fn has_opengrep() -> bool {
    crate::shared::tools::find("opengrep").is_some()
}

/// Where the Opengrep rules are kept, inside the app's data folder.
pub fn rules_dir(data: &Path) -> PathBuf {
    data.join("opengrep-rules")
}

fn fetched_at(dir: &Path) -> i64 {
    std::fs::read_to_string(dir.join(".fetched")).ok().and_then(|s| s.trim().parse().ok()).unwrap_or(0)
}

/// Downloads the community rule pack when it is missing or a week old. Keeps the old one if that fails.
pub async fn ensure_rules(c: &Client, data: &Path, at: i64) -> Res<PathBuf> {
    let dir = rules_dir(data);
    if at - fetched_at(&dir) < RULES_FRESH && dir.is_dir() {
        return Ok(dir);
    }
    let fallback = |e: String| {
        if dir.join(".fetched").is_file() { Ok(dir.clone()) } else { Err(e) }
    };
    let bytes = match c.get(RULES_URL).timeout(Duration::from_secs(180)).send().await.and_then(|r| r.error_for_status()) {
        Ok(r) => r.bytes().await.map_err(explain),
        Err(e) => Err(explain(e)),
    };
    let bytes = match bytes {
        Ok(b) if b.len() <= RULES_MAX_BYTES => b,
        Ok(_) => return fallback("The rule pack is larger than expected".into()),
        Err(e) => {
            return fallback(format!("The Opengrep rules could not be downloaded: GitHub {e}"));
        }
    };
    let fresh = data.join("opengrep-rules.new");
    let archive = data.join("opengrep-rules.tar.gz");
    let _ = std::fs::remove_dir_all(&fresh);
    std::fs::create_dir_all(&fresh).map_err(|e| e.to_string())?;
    std::fs::write(&archive, &bytes).map_err(|e| e.to_string())?;
    let args = ["-xzf".to_string(), archive.to_string_lossy().into_owned(), "-C".into(), fresh.to_string_lossy().into_owned(), "--strip-components=1".into()];
    let unpacked = crate::shared::tools::output("tar", &args, data, Duration::from_secs(120)).await;
    let _ = std::fs::remove_file(&archive);
    if let Err(e) = unpacked {
        let _ = std::fs::remove_dir_all(&fresh);
        return fallback(format!("The Opengrep rules could not be unpacked: {e}"));
    }
    std::fs::write(fresh.join(".fetched"), at.to_string()).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::rename(&fresh, &dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Runs Opengrep on one folder with the rule pack. `checked` is left for the caller to set.
pub async fn opengrep(folder: &Path, rules: &Path) -> Res<CodeScan> {
    let mut args: Vec<String> =
        ["scan", "--json", "--skip-invalid-configs", "--max-target-bytes", "1000000", "--timeout", "10", "-j", "2"].map(String::from).to_vec();
    for d in RULE_DIRS.iter().map(|d| rules.join(d)).filter(|d| d.is_dir()) {
        args.push("--config".into());
        args.push(d.to_string_lossy().into_owned());
    }
    for skip in ["node_modules", "dist", "build", "vendor", "target", "coverage"] {
        args.push("--exclude".into());
        args.push(skip.into());
    }
    args.push(".".into());
    let out = crate::shared::tools::output("opengrep", &args, folder, Duration::from_secs(20 * 60)).await?;
    parse(&out)
}

/// The id of an Opengrep rule without the folder the rule pack was read from: Opengrep names a rule read from
/// `/Users/me/…/opengrep-rules/python/x.yaml` as `Users.me.….opengrep-rules.python.x`.
pub fn rule_id(check: &str) -> &str {
    check.rsplit_once("opengrep-rules.").map_or(check, |(_, id)| id)
}

/// Whether an Opengrep rule is about security. The pack also holds rules on style, portability and correctness,
/// which flag thousands of lines in a typical project and are none of this board's business.
fn is_security(check: &str, category: Option<&str>) -> bool {
    match category {
        Some(c) => c.eq_ignore_ascii_case("security"),
        None => check.split('.').any(|part| part == "security"),
    }
}

/// Reads Opengrep's JSON output. Only security rules count, and informational results and those their rules rate
/// as low confidence are left out.
pub fn parse(json: &str) -> Res<CodeScan> {
    let v: Value = serde_json::from_str(json).map_err(|_| "Opengrep wrote output the app could not read".to_string())?;
    let mut out = CodeScan::default();
    for r in v["results"].as_array().into_iter().flatten() {
        let extra = &r["extra"];
        let meta = &extra["metadata"];
        let severity = match extra["severity"].as_str().unwrap_or_default().to_ascii_uppercase().as_str() {
            "ERROR" | "HIGH" | "CRITICAL" => "high",
            "WARNING" | "MEDIUM" => "moderate",
            _ => continue,
        };
        if meta["confidence"].as_str().is_some_and(|c| c.eq_ignore_ascii_case("low")) {
            continue;
        }
        let check = rule_id(r["check_id"].as_str().unwrap_or_default());
        let path = r["path"].as_str().unwrap_or_default().trim_start_matches("./").to_string();
        if check.is_empty() || path.is_empty() || !is_security(check, meta["category"].as_str()) {
            continue;
        }
        let rule = format!("opengrep:{check}");
        let test = crate::shared::paths::is_test(&path);
        out.issues.push(CodeIssue { rule: rule.clone(), severity: severity.into(), line: r["start"]["line"].as_u64().unwrap_or(0) as usize, test, path });
        if out.rules.contains_key(&rule) {
            continue;
        }
        let cwe = match &meta["cwe"] {
            Value::String(s) => Some(s.as_str()),
            Value::Array(a) => a.first().and_then(Value::as_str),
            _ => None,
        }
        .and_then(|c| c.split(':').next())
        .map(str::trim)
        .filter(|c| c.starts_with("CWE-"));
        let message: String = extra["message"].as_str().unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" ");
        let message: String = if message.chars().count() > 600 { format!("{}…", message.chars().take(600).collect::<String>()) } else { message };
        let url = meta["source"]
            .as_str()
            .or_else(|| meta["references"].as_array().and_then(|a| a.first()).and_then(Value::as_str))
            .filter(|u| u.starts_with("https://"))
            .unwrap_or("https://github.com/opengrep/opengrep-rules")
            .to_string();
        let detail = match cwe {
            Some(c) => format!("{message} ({c})"),
            None => message,
        };
        out.rules.insert(rule, CodeRule { title: humanize(check), detail, advice: OPENGREP_ADVICE.into(), url });
    }
    Ok(out)
}

/// Reads the code scans an earlier version saved inside the state, where every issue carried its rule's texts,
/// and keeps only what this version would have kept.
pub fn upgrade(old: Value) -> std::collections::HashMap<String, CodeScan> {
    #[derive(serde::Deserialize, Default)]
    #[serde(default)]
    struct OldIssue {
        rule: String,
        severity: String,
        title: String,
        detail: String,
        advice: String,
        url: String,
        path: String,
        line: usize,
        test: bool,
    }
    #[derive(serde::Deserialize, Default)]
    #[serde(default)]
    struct OldScan {
        checked: i64,
        issues: Vec<OldIssue>,
        error: Option<String>,
    }
    let old: std::collections::HashMap<String, OldScan> = serde_json::from_value(old).unwrap_or_default();
    old.into_iter()
        .map(|(id, o)| {
            let mut scan = CodeScan { checked: o.checked, error: o.error, ..Default::default() };
            for i in o.issues {
                let check = rule_id(i.rule.trim_start_matches("opengrep:"));
                if !is_security(check, None) {
                    continue;
                }
                let rule = format!("opengrep:{check}");
                scan.rules.entry(rule.clone()).or_insert(CodeRule { title: i.title, detail: i.detail, advice: i.advice, url: i.url });
                scan.issues.push(CodeIssue { rule, severity: i.severity, path: i.path, line: i.line, test: i.test });
            }
            (id, scan)
        })
        .collect()
}

/// Renames dismissals of Opengrep rules that an earlier version saved under ids with the rule pack's folder in
/// them, so they keep applying.
pub fn upgrade_dismissals(s: &mut State) {
    let old: Vec<String> = s.dismissed.keys().filter(|k| k.contains("|risk|opengrep:") && k.contains("opengrep-rules.")).cloned().collect();
    for key in old {
        let Some((head, check)) = key.split_once("|risk|opengrep:") else { continue };
        let renamed = format!("{head}|risk|opengrep:{}", rule_id(check));
        if let Some(d) = s.dismissed.remove(&key) {
            s.dismissed.entry(renamed).or_insert(d);
        }
    }
}

/// `javascript.express.security.audit.xss.direct-response-write` → "Direct response write".
fn humanize(check: &str) -> String {
    let last = check.rsplit('.').next().unwrap_or(check).replace(['-', '_'], " ");
    capitalize(last.trim())
}

/// One risk per kind of issue in a project, with every place it was found. Where Opengrep flagged a line, the
/// app's own rule for that line is left out.
pub fn risks(s: &State, f: &Folder, add: &mut AddRisk) {
    if !s.settings.code_scan {
        return;
    }
    let deep = s.code_scans.get(&f.id).filter(|c| c.error.is_none() && c.checked > 0);
    let flagged: HashSet<(&str, usize)> = deep.into_iter().flat_map(|c| &c.issues).map(|i| (i.path.as_str(), i.line)).collect();
    let own = f.scan.threats.code.iter().filter(|i| !flagged.contains(&(i.path.as_str(), i.line)));
    let mut by_rule: BTreeMap<&str, Vec<&CodeIssue>> = BTreeMap::new();
    for i in own.chain(deep.into_iter().flat_map(|c| &c.issues)) {
        by_rule.entry(&i.rule).or_default().push(i);
    }
    for (rule, list) in by_rule {
        let opengrep = rule.starts_with("opengrep:");
        let Some(says) = (if opengrep { deep.and_then(|c| c.rules.get(rule)).cloned() } else { app_rule(rule) }) else {
            continue;
        };
        let x = list[0];
        let only_tests = list.iter().all(|i| i.test);
        let habit = list.len() > HABIT;
        let severity = if only_tests {
            "low"
        } else {
            let worst = list.iter().filter(|i| !i.test).map(|i| level(&i.severity)).min_by_key(|s| crate::shared::findings::rank(s)).unwrap_or("moderate");
            if habit && crate::shared::findings::rank(worst) < crate::shared::findings::rank("moderate") { "moderate" } else { worst }
        };
        let files: HashSet<&str> = list.iter().map(|i| i.path.as_str()).collect();
        let title = if files.len() == 1 { format!("{} in {}", says.title, x.path.rsplit('/').next().unwrap_or(&x.path)) } else { says.title };
        let mut detail = says.detail;
        if only_tests {
            detail.push_str(" Only in tests or examples.");
        }
        if list.len() > MAX_PLACES {
            detail.push_str(&format!(" Found in {} places; the first {MAX_PLACES} are listed.", list.len()));
        }
        if habit && !only_tests {
            detail.push_str(" So many places usually means a pattern of this code base that the rule reads as a risk, so it counts as moderate at most.");
        }
        if opengrep {
            detail.push_str(" Found by Opengrep.");
        }
        let places = list.iter().take(MAX_PLACES).map(|i| Place { path: i.path.clone(), line: i.line }).collect();
        add("code", rule.into(), severity, title, detail, says.advice, places, says.url);
    }
}

fn level(s: &str) -> &'static str {
    match s {
        "critical" => "critical",
        "high" => "high",
        "low" => "low",
        _ => "moderate",
    }
}

/// Folders Opengrep should check now: not checked for a day, or for 15 minutes when the user asked for a check.
/// Forgets results of folders that are gone. Empty when code scanning is off.
pub fn due(s: &mut State, at: i64, manual: bool) -> Vec<(String, String, String)> {
    let fresh = if manual { SCAN_MANUAL_FRESH } else { SCAN_FRESH };
    let ids: HashSet<String> = s.folders.iter().map(|f| f.id.clone()).collect();
    s.code_scans.retain(|k, _| ids.contains(k));
    if !s.settings.code_scan {
        return vec![];
    }
    s.folders
        .iter()
        .filter(|f| f.error.is_none() && s.code_scans.get(&f.id).is_none_or(|c| at - c.checked >= fresh))
        .map(|f| (f.id.clone(), f.name.clone(), f.path.clone()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(rel: &str, text: &str) -> Vec<String> {
        let mut out = vec![];
        scan_file(text, rel, &mut out);
        out.into_iter().map(|i| format!("{}:{}", i.rule, i.line)).collect()
    }

    #[test]
    fn finds_risky_lines() {
        let js = "const a = eval(input);\nexec(`git log ${branch}`);\nel.innerHTML = html;\nfetch(u, { agent: new Agent({ rejectUnauthorized: false }) });\ndb.query(`SELECT * FROM t WHERE id = ${id}`);\n";
        assert_eq!(found("src/app.ts", js), ["eval:1", "shell-built:2", "html-from-variable:3", "tls-off:4", "sql-built:5"]);
        let py = "data = pickle.loads(body)\nconf = yaml.load(f)\nok = yaml.load(f, Loader=yaml.SafeLoader)\nrequests.get(u, verify=False)\ncur.execute(f\"SELECT * FROM t WHERE id = {i}\")\nos.system(\"rm \" + path)\n";
        assert_eq!(found("app/views.py", py), ["deserialize:1", "deserialize:2", "tls-off:4", "sql-built:5", "shell-built:6"]);
        let go = "tls.Config{InsecureSkipVerify: true}\nrows, _ := db.Query(fmt.Sprintf(\"SELECT * FROM t WHERE id = %s\", id))\n";
        assert_eq!(found("main.go", go), ["tls-off:1", "sql-built:2"]);
        assert_eq!(found("server/settings.py", "DEBUG = True\n"), ["debug-on:1"]);
        assert_eq!(found("index.php", "<?php eval($_GET['code']);\n"), ["request-to-sink:1"]);
    }

    #[test]
    fn leaves_safe_lines_alone() {
        let js = "model.eval();\nconst r = /x/.exec(`a${b}`);\n// eval(input)\nel.innerHTML = '';\ndb.query('SELECT 1', [id]);\nsql`SELECT * FROM t WHERE id = ${id}`;\n<div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(x) }} />\n<div dangerouslySetInnerHTML={{\n  __html: sanitizeHtml(x),\n}} />\n";
        assert!(found("src/app.tsx", js).is_empty(), "{:?}", found("src/app.tsx", js));
        assert!(found("app.py", "cur.execute(\"SELECT * FROM t WHERE id = %s\", (i,))\nliteral_eval(x)\n").is_empty());
        assert!(found("README.md", "eval(input)").is_empty());
        assert!(found("dist/app.min.js", "eval(input)").is_empty());
        assert!(found("app.py", "DEBUG = True\n").is_empty());
    }

    #[test]
    #[ignore]
    fn live_rules() {
        let dir = std::env::temp_dir().join(format!("sb-rules-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let c = crate::shared::http::client();
        let rules = tauri::async_runtime::block_on(ensure_rules(&c, &dir, now())).unwrap();
        let present: Vec<&str> = RULE_DIRS.iter().copied().filter(|d| rules.join(d).is_dir()).collect();
        println!("rule folders: {present:?}");
        assert!(present.len() >= 10);
        assert!(fetched_at(&rules) > 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_opengrep_output() {
        let json = r#"{"results":[
            {"check_id":"Users.me.Library.ApplicationSupport.app.opengrep-rules.javascript.lang.security.detect-child-process","path":"./src/run.js","start":{"line":7},
             "extra":{"severity":"ERROR","message":"Detected  calls to child_process\nwith a non-literal argument.","metadata":{"category":"security","cwe":["CWE-78: OS Command Injection"],"confidence":"MEDIUM","source":"https://semgrep.dev/r/x"}}},
            {"check_id":"javascript.lang.security.detect-child-process","path":"src/b.js","start":{"line":3},"extra":{"severity":"ERROR","message":"m","metadata":{}}},
            {"check_id":"python.lang.best-practice.x","path":"a.py","start":{"line":1},"extra":{"severity":"INFO","message":"m","metadata":{}}},
            {"check_id":"python.lang.security.y","path":"a.py","start":{"line":2},"extra":{"severity":"WARNING","message":"m","metadata":{"confidence":"LOW"}}},
            {"check_id":"typescript.react.portability.i18next.jsx-not-internationalized","path":"a.tsx","start":{"line":2},"extra":{"severity":"WARNING","message":"m","metadata":{"category":"portability"}}},
            {"check_id":"typescript.react.best-practice.react-props-spreading","path":"a.tsx","start":{"line":4},"extra":{"severity":"WARNING","message":"m"}}
        ],"errors":[]}"#;
        let scan = parse(json).unwrap();
        let rule = "opengrep:javascript.lang.security.detect-child-process";
        let got: Vec<_> = scan.issues.iter().map(|i| (i.rule.as_str(), i.path.as_str(), i.line, i.severity.as_str())).collect();
        assert_eq!(got, [(rule, "src/run.js", 7, "high"), (rule, "src/b.js", 3, "high")]);
        assert_eq!(scan.rules.len(), 1, "a rule's texts are kept once");
        assert_eq!(scan.rules[rule].title, "Detect child process");
        assert_eq!(scan.rules[rule].detail, "Detected calls to child_process with a non-literal argument. (CWE-78)");
        assert!(parse("not json").is_err());
    }

    #[test]
    fn drops_the_rule_pack_folder_from_rule_ids() {
        assert_eq!(rule_id("Users.me.Library.x.opengrep-rules.python.lang.security.y"), "python.lang.security.y");
        assert_eq!(rule_id("python.lang.security.y"), "python.lang.security.y");
    }

    #[test]
    fn upgrades_scans_saved_by_an_earlier_version() {
        let old = serde_json::json!({ "f": { "checked": 5, "issues": [
            { "rule": "opengrep:Users.me.opengrep-rules.js.security.x", "engine": "opengrep", "severity": "high", "title": "X", "detail": "D", "advice": "A", "url": "https://u", "path": "a.js", "line": 1, "test": false },
            { "rule": "opengrep:Users.me.opengrep-rules.js.security.x", "engine": "opengrep", "severity": "high", "title": "X", "detail": "D", "advice": "A", "url": "https://u", "path": "b.js", "line": 2, "test": false },
            { "rule": "opengrep:Users.me.opengrep-rules.ts.react.portability.i18n", "severity": "moderate", "path": "c.tsx", "line": 3 }
        ] } });
        let scans = upgrade(old);
        let f = &scans["f"];
        assert_eq!(f.checked, 5);
        assert_eq!(f.issues.iter().map(|i| (i.rule.as_str(), i.line)).collect::<Vec<_>>(), [("opengrep:js.security.x", 1), ("opengrep:js.security.x", 2)]);
        assert_eq!(f.rules["opengrep:js.security.x"], CodeRule { title: "X".into(), detail: "D".into(), advice: "A".into(), url: "https://u".into() });
        assert!(upgrade(serde_json::json!(null)).is_empty());
    }

    #[test]
    fn keeps_dismissals_of_renamed_rules() {
        let mut s = State::default();
        s.dismissed.insert("f|risk|opengrep:Users.me.opengrep-rules.js.security.x".into(), Dismissal::default());
        s.dismissed.insert("f|risk|eval".into(), Dismissal::default());
        upgrade_dismissals(&mut s);
        assert_eq!(s.dismissed.keys().collect::<Vec<_>>(), ["f|risk|eval", "f|risk|opengrep:js.security.x"]);
    }

    fn issue(rule: &str, path: &str, line: usize, test: bool) -> CodeIssue {
        CodeIssue { rule: rule.into(), severity: "high".into(), path: path.into(), line, test }
    }

    #[test]
    fn one_risk_per_kind_and_opengrep_wins_on_the_same_line() {
        let mut s = State::default();
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.threats.code = vec![issue("eval", "a.js", 1, false), issue("eval", "b.js", 2, false), issue("tls-off", "c.js", 3, true)];
        let says = CodeRule { title: "T".into(), ..Default::default() };
        let scan = CodeScan { checked: 1, issues: vec![issue("opengrep:x", "b.js", 2, false)], rules: [("opengrep:x".into(), says)].into(), error: None };
        s.code_scans.insert("f".into(), scan);
        let mut got = vec![];
        risks(&s, &f, &mut |_, id, sev, title, detail, _, places, _| got.push((id, sev, title, places.len(), detail.ends_with("Found by Opengrep."))));
        assert_eq!(
            got,
            [
                ("eval".to_string(), "high", "Code run from a string in a.js".to_string(), 1, false),
                ("opengrep:x".into(), "high", "T in b.js".into(), 1, true),
                ("tls-off".into(), "low", "TLS certificate checks turned off in c.js".into(), 1, false)
            ]
        );
        s.settings.code_scan = false;
        got.clear();
        risks(&s, &f, &mut |_, id, sev, title, detail, _, places, _| got.push((id, sev, title, places.len(), detail.is_empty())));
        assert!(got.is_empty());
    }

    #[test]
    fn a_rule_flagging_a_habit_of_the_code_counts_as_moderate_at_most() {
        let s = State::default();
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.threats.code = (1..=HABIT + 1).map(|n| issue("eval", "a.js", n, false)).collect();
        let mut got = vec![];
        risks(&s, &f, &mut |_, _, sev, _, detail, _, places, _| got.push((sev, places.len(), detail)));
        let (sev, places, detail) = &got[0];
        assert_eq!((*sev, *places), ("moderate", MAX_PLACES));
        assert!(detail.contains("moderate at most"), "{detail}");
        f.scan.threats.code.truncate(HABIT);
        got.clear();
        risks(&s, &f, &mut |_, _, sev, _, detail, _, places, _| got.push((sev, places.len(), detail)));
        assert_eq!(got[0].0, "high");
    }

    #[test]
    fn checks_each_folder_once_a_day_or_sooner_when_asked() {
        let folder = |id: &str| Folder { id: id.into(), name: id.into(), path: format!("/{id}"), ..Default::default() };
        let mut s = State { folders: vec![folder("a"), folder("b"), Folder { error: Some("gone".into()), ..folder("c") }], ..Default::default() };
        s.code_scans.insert("a".into(), CodeScan { checked: 1000, ..Default::default() });
        s.code_scans.insert("old".into(), CodeScan::default());
        let ids = |v: Vec<(String, String, String)>| v.into_iter().map(|d| d.0).collect::<Vec<_>>();
        assert_eq!(ids(due(&mut s, 1000 + 3600, false)), ["b"]);
        assert!(!s.code_scans.contains_key("old"));
        assert_eq!(ids(due(&mut s, 1000 + 3600, true)), ["a", "b"]);
        s.settings.code_scan = false;
        assert!(due(&mut s, 1000 + 3600, true).is_empty());
    }
}
