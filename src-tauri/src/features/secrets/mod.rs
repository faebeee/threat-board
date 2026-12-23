//! Leaked secrets: key formats that providers made recognisable, in files that git does not ignore.
//!
//! Only reads files. A secret never leaves the computer and is never stored: only a short, masked hint and a
//! one-way fingerprint are kept.
mod past;

pub use past::{refresh as refresh_past, risks as past_risks};

use crate::shared::findings::{AddRisk, Place};
use crate::shared::model::*;
use crate::shared::paths::is_test;
use crate::shared::text;
use regex::{Regex, RegexSet};
use std::collections::{BTreeMap, HashSet};
use std::sync::LazyLock;

/// (what it is, severity, pattern). Only formats that providers made recognisable, to avoid guessing.
const SECRETS: &[(&str, &str, &str)] = &[
    ("AWS access key", "critical", r"\b(?:AKIA|ASIA)[A-Z2-7]{16}\b"),
    ("GitHub token", "critical", r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})"),
    ("GitLab token", "critical", r"\bglpat-[A-Za-z0-9_-]{20,}"),
    ("Stripe live key", "critical", r"\b[sr]k_live_[A-Za-z0-9]{20,}"),
    ("npm token", "critical", r"\bnpm_[A-Za-z0-9]{36}\b"),
    ("PyPI token", "critical", r"\bpypi-AgEI[A-Za-z0-9_-]{50,}"),
    ("Anthropic API key", "critical", r"\bsk-ant-(?:api|admin)\d\d-[A-Za-z0-9_-]{60,}"),
    ("OpenAI API key", "critical", r"\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{16,}T3BlbkFJ[A-Za-z0-9_-]{16,}"),
    ("Slack token", "critical", r"\bxox[abeoprs]-[A-Za-z0-9-]{20,}"),
    ("SendGrid API key", "critical", r"\bSG\.[A-Za-z0-9_-]{20,24}\.[A-Za-z0-9_-]{39,50}"),
    ("DigitalOcean token", "critical", r"\bdo[opr]_v1_[a-f0-9]{64}\b"),
    ("Hugging Face token", "high", r"\bhf_[A-Za-z0-9]{34,}\b"),
    ("Slack webhook", "high", r"https://hooks\.slack\.com/services/T[A-Z0-9]{6,}/B[A-Z0-9]{6,}/[A-Za-z0-9]{20,}"),
    ("Discord webhook", "high", r"https://(?:\w+\.)?discord(?:app)?\.com/api/webhooks/\d{15,}/[\w-]{50,}"),
    ("Telegram bot token", "high", r"\b\d{8,10}:AA[A-Za-z0-9_-]{32,34}\b"),
    ("Private key", "critical", r"-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----\s*[A-Za-z0-9+/=]{16}"),
    ("Database password", "high", r#"\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?)://[^\s:/@'"`<>${}]+:[^\s@/'"`<>${}]{6,}@[\w.-]+"#),
    // Meant to be public in web apps, but often left unrestricted.
    ("Google API key", "moderate", r"\bAIza[A-Za-z0-9_-]{35}\b"),
];
/// Text that one of the patterns needs. Most files have none, and this check is far cheaper.
const MARKS: &[&str] = &[
    "AKIA",
    "ASIA",
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "ghr_",
    "github_pat_",
    "glpat-",
    "k_live_",
    "npm_",
    "pypi-AgEI",
    "sk-ant-",
    "T3BlbkFJ",
    "xox",
    "SG.",
    "_v1_",
    "hf_",
    "hooks.slack.com",
    "/api/webhooks/",
    ":AA",
    "PRIVATE KEY-----",
    "AIza",
];
const MARKED_URLS: &[&str] = &["postgres", "mysql://", "mariadb://", "mongodb", "redis", "amqp"];

/// Whether the text has any of the marks a pattern needs.
fn may_hold_secret(text: &str) -> bool {
    MARKS.iter().any(|m| text.contains(m)) || (text.contains("://") && MARKED_URLS.iter().any(|m| text.contains(m)))
}

static SECRET_SET: LazyLock<RegexSet> = LazyLock::new(|| RegexSet::new(SECRETS.iter().map(|s| s.2)).unwrap());
static SECRET_RE: LazyLock<Vec<Regex>> = LazyLock::new(|| SECRETS.iter().map(|s| Regex::new(s.2).unwrap()).collect());

/// Looks for secrets in one file. Only a short, masked hint and a fingerprint of each are kept.
pub fn find(text: &str, rel: &str, out: &mut Vec<Secret>) {
    if !may_hold_secret(text) {
        return;
    }
    let mut seen = HashSet::new();
    for i in SECRET_SET.matches(text) {
        for m in SECRET_RE[i].find_iter(text) {
            let value = m.as_str();
            if is_placeholder(value, SECRETS[i].0) {
                continue;
            }
            let fingerprint = fingerprint(value);
            if !seen.insert(fingerprint.clone()) {
                continue;
            }
            let hint = match SECRETS[i].0 {
                "Private key" => String::new(),
                "Database password" => value.split("://").next().unwrap_or_default().to_string() + "://…@" + value.rsplit('@').next().unwrap_or_default(),
                "Slack webhook" | "Discord webhook" => String::new(),
                "Telegram bot token" => String::new(),
                _ => format!("{}…", &value[..value.len().min(7)]),
            };
            let example = rel.to_lowercase().contains("example") || rel.ends_with(".md");
            out.push(Secret {
                rule: SECRETS[i].0.into(),
                hint,
                fingerprint,
                path: rel.into(),
                line: text::line_of(text, m.start()),
                test: is_test(rel) || example,
            });
        }
    }
}

/// Example values, local databases and other values that are not real secrets.
fn is_placeholder(value: &str, rule: &str) -> bool {
    let l = value.to_lowercase();
    if rule == "Database password" {
        let host = l.rsplit('@').next().unwrap_or_default();
        let pass = l.rsplit_once('@').and_then(|(a, _)| a.rsplit(':').next()).unwrap_or_default();
        // Development databases and compose service names are not reachable from outside.
        return !host.contains('.')
            || host.starts_with("127.")
            || host.contains("example.")
            || ["password", "passwd", "secret", "changeme", "postgres", "example", "your", "xxx"].iter().any(|w| pass.contains(w));
    }
    let distinct = value.chars().collect::<HashSet<_>>().len();
    ["example", "xxxx", "your_", "your-", "placeholder", "redacted", "dummy", "abcdef", "123456789"].iter().any(|w| l.contains(w)) || distinct < 10
}

/// FNV-1a. These values have far too much entropy to be guessed back from 64 bits.
fn fingerprint(s: &str) -> String {
    let h = s.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3));
    format!("{h:016x}")
}

/// One risk per secret, however often it appears in the folder.
pub fn risks(f: &Folder, add: &mut AddRisk) {
    // Secrets, one entry per secret however often it appears.
    let mut secrets: BTreeMap<&str, Vec<&Secret>> = BTreeMap::new();
    for x in &f.scan.threats.secrets {
        secrets.entry(&x.fingerprint).or_default().push(x);
    }
    for (fp, uses) in secrets {
        let x = uses[0];
        let base = SECRETS.iter().find(|r| r.0 == x.rule).map_or("high", |r| r.1);
        let only_tests = uses.iter().all(|u| u.test);
        let hint = if x.hint.is_empty() { String::new() } else { format!(" ({})", x.hint) };
        add(
            "secret",
            fp.into(),
            if only_tests { "low" } else { base },
            format!("{} in {}", x.rule, x.path.rsplit('/').next().unwrap_or(&x.path)),
            format!(
                "A value that looks like a {}{hint} is in a file that git does not ignore{}.",
                lower_first(&x.rule),
                if only_tests { ", in a test or example" } else { "" }
            ),
            "If it is real, revoke it at the provider first, then move it out of the code. Deleting the line is not enough: it stays in the git history."
                .into(),
            uses.iter().map(|u| Place { path: u.path.clone(), line: u.line }).collect(),
            String::new(),
        );
    }
}

/// The rule name inside a sentence: "Private key" becomes "private key", while AWS and npm keep their case.
fn lower_first(s: &str) -> String {
    // Keeps names such as AWS and npm as they are.
    match s.split_whitespace().next() {
        Some("Private" | "Database") => s[..1].to_lowercase() + &s[1..],
        _ => s.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Put together at run time, so that this file does not trip secret scanners itself.
    pub(super) fn fake(prefix: &str, n: usize) -> String {
        let pool: Vec<char> = "q7Zk2Wm9Xb4Tn8Rv3Lc6Yd5Hf1Gj0PsAeUo".chars().collect();
        prefix.to_string() + &(0..n).map(|i| pool[(i * 8 + 3) % pool.len()]).collect::<String>()
    }

    fn found(text: &str, rel: &str) -> Vec<Secret> {
        let mut out = vec![];
        find(text, rel, &mut out);
        out
    }

    #[test]
    fn finds_secrets_without_keeping_them() {
        let token = fake("ghp_", 36);
        let s = found(&format!("a\nconst t = \"{token}\";"), "src/a.ts");
        assert_eq!((s.len(), s[0].line, s[0].rule.as_str(), s[0].test), (1, 2, "GitHub token", false));
        let stored = serde_json::to_string(&s).unwrap();
        assert!(!stored.contains(&token) && !stored.contains(&token[8..20]));
        assert!(found(&token, "src/a.test.ts")[0].test);
        let key = format!("-----BEGIN {} KEY-----\nMIIEvQIBADANBgkqhkiG9w0B\n", "PRIVATE");
        assert_eq!(found(&key, "k.pem")[0].rule, "Private key");
    }

    #[test]
    fn every_pattern_passes_the_quick_check() {
        let key = fake("", 80);
        let samples = [
            // Made up; built from parts so that secret scanners do not take it for a real key.
            ["AKIA", "Q7ZKWXBTRVLCYDHF"].concat(),
            fake("ghs_", 36),
            fake("github_pat_", 70),
            fake("glpat-", 20),
            fake("rk_live_", 24),
            fake("npm_", 36),
            fake("pypi-AgEI", 60),
            fake("sk-ant-api03-", 70),
            format!("sk-proj-{}T3BlbkFJ{}", &key[..20], &key[20..40]),
            fake("xoxb-", 24),
            format!("SG.{}.{}", &key[..22], &key[22..65]),
            format!("dop_v1_{}", "0a1b2c3d4e5f6789".repeat(4)),
            fake("hf_", 34),
            format!("https://hooks.slack.com/services/T0A1B2C3D/B0A1B2C3D/{}", &key[..24]),
            format!("https://discord.com/api/webhooks/112233445566778899/{}", &key[..60]),
            format!("12345678:AA{}", &key[..33]),
            format!("-----BEGIN RSA {} KEY-----\nMIIEvQIBADANBgkqhkiG9w0B", "PRIVATE"),
            "mongodb+srv://app:k2j3h4k2@db.acme.com".into(),
            fake("AIza", 35),
        ];
        let rules: HashSet<String> = samples.iter().flat_map(|s| found(s, "a.ts")).map(|s| s.rule).collect();
        assert_eq!(rules.len(), SECRETS.len(), "{rules:?}");
    }

    #[test]
    fn ignores_placeholders() {
        for t in [
            "AKIAIOSFODNN7EXAMPLE",
            concat!("sk_", "live_xxxxxxxxxxxxxxxxxxxxxxxx"),
            "postgres://user:password@db.acme.com/x",
            "postgres://app:s3cretish9@localhost:5432/x",
            "postgres://app:${DB_PASS}@db.acme.com/x",
            "mysql://app:k2j3h4k2@db:3306/x",
        ] {
            assert!(found(t, "a.ts").is_empty(), "{t}");
        }
        assert_eq!(found("postgres://app:k2j3h4k2@db.acme.com/x", "a.ts")[0].hint, "postgres://…@db.acme.com");
    }

    #[test]
    fn reports_each_secret_once() {
        let token = fake("ghp_", 36);
        // The same value twice in one file is one place.
        let mut f = Folder { id: "f".into(), ..Default::default() };
        find(&format!("a = \"{token}\"\nb = \"{token}\""), "src/a.ts", &mut f.scan.threats.secrets);
        find(&token, "src/a.test.ts", &mut f.scan.threats.secrets);
        let mut got = vec![];
        risks(&f, &mut |kind, _, severity, title, _, _, places, _| got.push((kind, severity, title, places.len())));
        assert_eq!(got, [("secret", "critical", "GitHub token in a.ts".to_string(), 2)]);
        assert_eq!(lower_first("Private key"), "private key");
        assert_eq!(lower_first("AWS access key"), "AWS access key");
    }
}
