//! News sources: RSS, Atom, JSON Feed, and X.
use crate::shared::http::{Res, explain};
use crate::shared::model::{NewsItem, Source, State, now};
use regex::Regex;
use reqwest::Client;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::LazyLock;
use url::Url;

const MAX_BYTES: usize = 12_000_000;
const DAY: i64 = 86_400;
/// News older than this is dropped.
pub const KEEP_DAYS: i64 = 45;

static CVE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\bCVE-\d{4}-\d{4,7}\b").unwrap());
static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<(?:script|style)\b.*?</(?:script|style)>|<!--.*?-->|<[^>]*>").unwrap());
static FEED_LINK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?is)<link\b[^>]*application/(?:rss\+xml|atom\+xml|feed\+json)[^>]*>"#).unwrap());
static HREF: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?is)\bhref\s*=\s*["']?([^"'\s>]+)"#).unwrap());

/// The news sources every board starts with: name and feed address.
pub const DEFAULTS: &[(&str, &str)] = &[
    ("The Hacker News", "https://feeds.feedburner.com/TheHackersNews"),
    ("BleepingComputer", "https://www.bleepingcomputer.com/feed/"),
    ("Socket", "https://socket.dev/api/blog/feed.atom"),
    ("Aikido", "https://www.aikido.dev/blog/rss.xml"),
    ("Datadog Security Labs", "https://securitylabs.datadoghq.com/rss/feed.xml"),
    ("SANS Internet Storm Center", "https://isc.sans.edu/rssfeed_full.xml"),
    // Supply chain and package registries
    ("StepSecurity", "https://www.stepsecurity.io/blog/rss.xml"),
    ("SafeDep", "https://safedep.io/rss.xml"),
    ("JFrog Security Research", "https://research.jfrog.com/rss.xml"),
    ("Snyk", "https://snyk.io/blog/feed/"),
    ("ReversingLabs", "https://www.reversinglabs.com/blog/rss.xml"),
    ("Wiz", "https://www.wiz.io/feed/rss.xml"),
    ("GitHub Security Blog", "https://github.blog/security/feed/"),
    ("Node.js security releases", "https://nodejs.org/en/feed/vulnerability.xml"),
    ("PyPI Blog", "https://blog.pypi.org/feed_rss_created.xml"),
    ("Sonatype", "https://www.sonatype.com/blog/rss.xml"),
    ("Checkmarx", "https://checkmarx.com/feed/"),
    ("Endor Labs", "https://www.endorlabs.com/learn/rss.xml"),
    ("OpenSSF", "https://openssf.org/feed/"),
    // Advisories from vendors and projects
    ("CISA advisories", "https://www.cisa.gov/cybersecurity-advisories/all.xml"),
    ("RustSec advisories", "https://rustsec.org/feed.xml"),
    ("Kubernetes CVE feed", "https://kubernetes.io/docs/reference/issues-security/official-cve-feed/feed.xml"),
    ("GitLab security releases", "https://about.gitlab.com/security-releases.xml"),
    // Vulnerability research
    ("oss-security mailing list", "https://seclists.org/rss/oss-sec.rss"),
    ("Full Disclosure mailing list", "https://seclists.org/rss/fulldisclosure.rss"),
    ("Project Zero", "https://projectzero.google/feed.xml"),
    ("watchTowr Labs", "https://labs.watchtowr.com/rss/"),
    ("PortSwigger Research", "https://portswigger.net/research/rss"),
    ("Unit 42", "https://unit42.paloaltonetworks.com/feed/"),
    ("Cisco Talos", "https://blog.talosintelligence.com/rss/"),
    ("Microsoft Security Blog", "https://www.microsoft.com/en-us/security/blog/feed/"),
    ("Trail of Bits", "https://blog.trailofbits.com/feed/"),
    ("Rapid7", "https://www.rapid7.com/blog/rss/"),
    ("Check Point Research", "https://research.checkpoint.com/feed/"),
    ("Securelist", "https://securelist.com/feed/"),
    // Reporting
    ("Krebs on Security", "https://krebsonsecurity.com/feed/"),
    ("SecurityWeek", "https://www.securityweek.com/feed/"),
    ("The Record", "https://therecord.media/feed"),
    ("The Register Security", "https://www.theregister.com/security/headlines.atom"),
    ("Dark Reading", "https://www.darkreading.com/rss.xml"),
    ("Security Affairs", "https://securityaffairs.com/feed"),
    ("Ars Technica Security", "https://arstechnica.com/security/feed/"),
];

/// How many of `DEFAULTS` shipped before `State::offered` existed.
const FIRST_DEFAULTS: usize = 6;

/// Adds built-in sources this installation has not seen yet. Returns whether any were added.
pub fn offer_defaults(s: &mut State) -> bool {
    if s.seeded && s.offered.is_empty() {
        s.offered = DEFAULTS[..FIRST_DEFAULTS].iter().map(|(_, u)| u.to_string()).collect();
    }
    s.seeded = true;
    let before = s.sources.len();
    for (name, url) in DEFAULTS {
        if s.offered.insert(url.to_string()) && !s.sources.iter().any(|x| x.target == *url) {
            s.sources.push(new_source("rss", name, url));
        }
    }
    s.sources.len() > before
}

/// A new, enabled source. Its id comes from its kind and address, so the same source cannot be added twice.
pub fn new_source(kind: &str, name: &str, target: &str) -> Source {
    Source { id: format!("{kind}:{target}"), kind: kind.into(), name: name.into(), target: target.into(), enabled: true, ..Default::default() }
}

/// What the user typed as a new source.
#[derive(Debug, PartialEq)]
pub enum Input {
    X { name: String, query: String },
    Web(String),
}

/// Works out what the user typed: an X account, an X search, a feed, or a page that may link to one.
pub fn interpret(input: &str) -> Res<Input> {
    let input = input.trim();
    if input.is_empty() {
        return Err("Enter a feed address, an @account or an X search".into());
    }
    let handle_ok = |h: &str| !h.is_empty() && h.len() <= 15 && h.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    let account = |h: &str| Input::X { name: format!("@{h}"), query: format!("from:{h} -is:retweet -is:reply") };
    if let Some(h) = input.strip_prefix('@').filter(|h| handle_ok(h)) {
        return Ok(account(h));
    }
    if let Some(q) = input.strip_prefix("x:").map(str::trim).filter(|q| !q.is_empty()) {
        return Ok(Input::X { name: format!("X search: {q}"), query: format!("{q} -is:retweet") });
    }
    let full = if input.contains("://") { input.to_string() } else { format!("https://{input}") };
    let url = Url::parse(&full).map_err(|_| "That is not a web address, an @account or an x: search".to_string())?;
    let host = url.host_str().unwrap_or_default().trim_start_matches("www.").to_string();
    if !matches!(url.scheme(), "http" | "https") || !host.contains('.') || input.contains(' ') {
        return Err("That is not a web address, an @account or an x: search. To search X, start with x:".into());
    }
    let path: Vec<&str> = url.path().split('/').filter(|p| !p.is_empty()).collect();
    match host.as_str() {
        "x.com" | "twitter.com" | "mobile.twitter.com" => {
            if path.first() == Some(&"search") {
                let q = url.query_pairs().find(|(k, _)| k == "q").map(|(_, v)| v.into_owned());
                let q = q.ok_or("This X search link has no search terms")?;
                return Ok(Input::X { name: format!("X search: {q}"), query: format!("{q} -is:retweet") });
            }
            path.first().filter(|h| handle_ok(h)).map(|h| account(h)).ok_or_else(|| "Use a link to an X account, such as x.com/CISACyber".into())
        }
        // Reddit and GitHub publish feeds without advertising them on the page.
        "reddit.com" | "old.reddit.com" if path.first() == Some(&"r") && path.len() == 2 => {
            Ok(Input::Web(format!("https://www.reddit.com/r/{}/.rss", path[1])))
        }
        "github.com" if path.len() == 2 => Ok(Input::Web(format!("https://github.com/{}/{}/releases.atom", path[0], path[1]))),
        // Mastodon profiles
        _ if path.len() == 1 && path[0].starts_with('@') && !path[0].ends_with(".rss") => Ok(Input::Web(format!("https://{host}/{}.rss", path[0]))),
        _ => Ok(Input::Web(full)),
    }
}

async fn download(c: &Client, url: &str) -> Res<(Url, Vec<u8>)> {
    let mut r = c.get(url).send().await.and_then(|r| r.error_for_status()).map_err(explain)?;
    let base = r.url().clone();
    let mut body = vec![];
    while let Some(chunk) = r.chunk().await.map_err(explain)? {
        body.extend_from_slice(&chunk);
        if body.len() > MAX_BYTES {
            return Err("is larger than 12 MB".into());
        }
    }
    Ok((base, body))
}

/// Turns a web address into a working feed, following the page's feed link if needed.
pub async fn discover(c: &Client, url: &str) -> Res<(Source, Vec<NewsItem>)> {
    let (base, body) = download(c, url).await.map_err(|e| format!("{url} {e}"))?;
    let build = |feed_url: &str, body: &[u8]| -> Option<(Source, Vec<NewsItem>)> {
        let mut source = new_source("rss", "", feed_url);
        let (title, items) = parse(body, &source.id, feed_url)?;
        source.name = title.unwrap_or_else(|| Url::parse(feed_url).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_else(|| feed_url.into()));
        source.last_fetch = now();
        Some((source, items))
    };
    if let Some(found) = build(url, &body) {
        return Ok(found);
    }
    let html = String::from_utf8_lossy(&body);
    for link in FEED_LINK.find_iter(&html).take(3) {
        let Some(href) = HREF.captures(link.as_str()).map(|c| clean(&c[1], 2000)) else {
            continue;
        };
        let Ok(feed) = base.join(&href) else { continue };
        if let Ok((_, body)) = download(c, feed.as_str()).await
            && let Some(found) = build(feed.as_str(), &body)
        {
            return Ok(found);
        }
    }
    Err("No feed found on that page. Look for an RSS or Atom link on the site and paste that address".into())
}

/// Reads the items of an RSS, Atom or JSON feed.
pub async fn fetch_rss(c: &Client, source: &Source) -> Res<Vec<NewsItem>> {
    let (_, body) = download(c, &source.target).await.map_err(|e| format!("The feed {e}"))?;
    parse(&body, &source.id, &source.target).map(|(_, i)| i).ok_or_else(|| "The address no longer returns a feed".into())
}

fn parse(body: &[u8], source_id: &str, base: &str) -> Option<(Option<String>, Vec<NewsItem>)> {
    let feed = feed_rs::parser::Builder::new().base_uri(Some(base)).build().parse(body).ok()?;
    let items = feed
        .entries
        .into_iter()
        .map(|e| {
            let raw = e.summary.map(|s| s.content).or_else(|| e.content.and_then(|c| c.body)).unwrap_or_default();
            let title = e.title.map(|t| clean(&t.content, 300)).unwrap_or_default();
            let full = clean(&raw, 20_000);
            let cves = find_cves(&format!("{title} {full}"));
            let summary = shorten(&full, 320);
            let url = e
                .links
                .iter()
                .find(|l| l.rel.as_deref().is_none_or(|r| r == "alternate"))
                .or(e.links.first())
                .map(|l| l.href.clone())
                .filter(|u| u.starts_with("https://") || u.starts_with("http://"))
                .unwrap_or_default();
            let published = e.published.or(e.updated).map_or_else(now, |d| d.timestamp().as_second()).min(now());
            NewsItem {
                id: format!("{source_id}#{}", e.id),
                source_id: source_id.into(),
                title: if title.is_empty() { shorten(&summary, 120) } else { title },
                summary,
                url,
                published,
                cves,
                group: String::new(),
            }
        })
        .collect();
    Some((feed.title.map(|t| clean(&t.content, 80)).filter(|t| !t.is_empty()), items))
}

/// The CVE ids named in a text, upper case, each once, in order.
pub fn find_cves(text: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for m in CVE.find_iter(text) {
        let id = m.as_str().to_uppercase();
        if !out.contains(&id) {
            out.push(id);
        }
    }
    out
}

/// Feed content is untrusted markup; the UI only ever receives plain text.
fn clean(html: &str, max: usize) -> String {
    let text = TAG.replace_all(html, " ");
    let mut out = String::new();
    let mut rest = text.as_ref();
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let end = rest.bytes().take(12).position(|b| b == b';');
        let decoded = end.and_then(|e| {
            let name = &rest[1..e];
            Some(match name {
                "amp" => '&',
                "lt" => '<',
                "gt" => '>',
                "quot" => '"',
                "apos" => '\'',
                "nbsp" => ' ',
                "hellip" => '…',
                "ndash" => '–',
                "mdash" => '—',
                "lsquo" => '‘',
                "rsquo" => '’',
                "ldquo" => '“',
                "rdquo" => '”',
                _ => {
                    let n = name.strip_prefix('#')?;
                    let code = match n.strip_prefix(['x', 'X']) {
                        Some(h) => u32::from_str_radix(h, 16).ok()?,
                        None => n.parse().ok()?,
                    };
                    char::from_u32(code)?
                }
            })
        });
        match (decoded, end) {
            (Some(c), Some(e)) => {
                out.push(c);
                rest = &rest[e + 1..];
            }
            _ => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max).collect()
}

fn shorten(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.into();
    }
    let cut: String = s.chars().take(max).collect();
    format!("{}…", cut.rsplit_once(' ').map_or(cut.as_str(), |(a, _)| a))
}

/// Reads recent posts through the official X API. Every post read is billed, so later calls only
/// ask for posts newer than the last one seen.
pub async fn fetch_x(c: &Client, source: &Source, token: &str) -> Res<(Vec<NewsItem>, Option<String>)> {
    // The API rejects ids older than its seven day search window.
    let since = source.since_id.as_deref().filter(|_| now() - source.last_fetch < 6 * DAY);
    let mut url = Url::parse("https://api.x.com/2/tweets/search/recent").unwrap();
    url.query_pairs_mut()
        .append_pair("query", &source.target)
        .append_pair("max_results", if since.is_some() { "50" } else { "10" })
        .append_pair("tweet.fields", "created_at,author_id")
        .append_pair("expansions", "author_id")
        .append_pair("user.fields", "username");
    if let Some(s) = since {
        url.query_pairs_mut().append_pair("since_id", s);
    }
    let r = c.get(url).bearer_auth(token).send().await.map_err(|e| format!("X {}", explain(e)))?;
    let status = r.status().as_u16();
    if status != 200 {
        return Err(match status {
            401 => "X rejected the API token. Check it in Sources".into(),
            402 => "Your X developer account has no credits left".into(),
            403 => "Your X developer account has no access to recent search".into(),
            429 => "X is limiting requests. The next check will try again".into(),
            400 => "X did not accept this search".into(),
            s => format!("X answered with status {s}"),
        });
    }
    let v: Value = r.json().await.map_err(|e| format!("X {}", explain(e)))?;
    Ok(parse_x(&v, &source.id))
}

fn parse_x(v: &Value, source_id: &str) -> (Vec<NewsItem>, Option<String>) {
    let users: HashMap<&str, &str> =
        v["includes"]["users"].as_array().into_iter().flatten().filter_map(|u| Some((u["id"].as_str()?, u["username"].as_str()?))).collect();
    let items = v["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|t| {
            let id = t["id"].as_str()?;
            let user = t["author_id"].as_str().and_then(|a| users.get(a)).copied().unwrap_or("i");
            let text = clean(t["text"].as_str()?, 2000);
            let published = t["created_at"].as_str().and_then(|d| chrono::DateTime::parse_from_rfc3339(d).ok());
            Some(NewsItem {
                id: format!("{source_id}#{id}"),
                source_id: source_id.into(),
                cves: find_cves(&text),
                title: text,
                summary: if user == "i" { String::new() } else { format!("@{user}") },
                url: format!("https://x.com/{user}/status/{id}"),
                published: published.map_or_else(now, |d| d.timestamp()),
                group: String::new(),
            })
        })
        .collect();
    (items, v["meta"]["newest_id"].as_str().map(str::to_string))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn interprets_input() {
        let x = |n: &str, q: &str| Input::X { name: n.into(), query: q.into() };
        assert_eq!(interpret("@CISACyber").unwrap(), x("@CISACyber", "from:CISACyber -is:retweet -is:reply"));
        assert_eq!(interpret("https://x.com/CISACyber?s=20").unwrap(), x("@CISACyber", "from:CISACyber -is:retweet -is:reply"));
        assert_eq!(interpret("x: npm malware").unwrap(), x("X search: npm malware", "npm malware -is:retweet"));
        assert_eq!(interpret("https://x.com/search?q=CVE%20npm").unwrap(), x("X search: CVE npm", "CVE npm -is:retweet"));
        assert_eq!(interpret("krebsonsecurity.com").unwrap(), Input::Web("https://krebsonsecurity.com".into()));
        assert_eq!(interpret("https://infosec.exchange/@briankrebs").unwrap(), Input::Web("https://infosec.exchange/@briankrebs.rss".into()));
        assert_eq!(interpret("github.com/nodejs/node").unwrap(), Input::Web("https://github.com/nodejs/node/releases.atom".into()));
        assert!(interpret("npm malware").is_err());
        assert!(interpret("file:///etc/passwd").is_err());
    }

    #[test]
    fn offers_each_default_once() {
        // An installation from before `offered`, whose user removed all but one source and added Krebs.
        let mut s = State { seeded: true, ..Default::default() };
        s.sources = vec![new_source("rss", "x", DEFAULTS[0].1), new_source("rss", "mine", "https://krebsonsecurity.com/feed/")];
        assert!(offer_defaults(&mut s));
        assert_eq!(s.sources.len(), 2 + DEFAULTS.len() - FIRST_DEFAULTS - 1);
        assert!(!s.sources.iter().any(|x| x.target == DEFAULTS[1].1));
        s.sources.clear();
        assert!(!offer_defaults(&mut s));
        assert!(s.sources.is_empty());

        let mut fresh = State::default();
        assert!(offer_defaults(&mut fresh));
        assert_eq!(fresh.sources.len(), DEFAULTS.len());
    }

    #[test]
    #[ignore]
    fn live_defaults() {
        let c = crate::shared::http::client();
        let results = tauri::async_runtime::block_on(futures::future::join_all(DEFAULTS.iter().map(|(n, u)| {
            let c = c.clone();
            async move { (*n, fetch_rss(&c, &new_source("rss", n, u)).await) }
        })));
        let recent = now() - KEEP_DAYS * DAY;
        for (name, r) in &results {
            match r {
                Ok(i) => println!(
                    "{name} -> {} items, {} recent, {} without link",
                    i.len(),
                    i.iter().filter(|n| n.published > recent).count(),
                    i.iter().filter(|n| n.url.is_empty()).count()
                ),
                Err(e) => println!("{name} -> FAILED {e}"),
            }
        }
        assert!(results.iter().all(|(_, r)| r.as_ref().is_ok_and(|i| !i.is_empty())));
    }

    #[test]
    fn cleans_markup() {
        assert_eq!(clean("<p>a &amp; b&#8217;s</p><script>evil()</script> &lt;i&gt; R&D", 99), "a & b’s <i> R&D");
        assert_eq!(find_cves("cve-2021-44228, CVE-2021-44228"), ["CVE-2021-44228"]);
    }

    #[test]
    fn parses_feeds_and_posts() {
        let rss = br#"<rss version="2.0"><channel><title>N</title><item><title>Bug CVE-2024-12345</title><link>https://e.com/a</link><description>&lt;b&gt;hi&lt;/b&gt;</description><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item><item><title>t</title><link>javascript:alert(1)</link></item></channel></rss>"#;
        let (title, items) = parse(rss, "s", "https://e.com/feed").unwrap();
        assert_eq!(title.as_deref(), Some("N"));
        assert_eq!((items[0].summary.as_str(), items[0].url.as_str()), ("hi", "https://e.com/a"));
        assert_eq!(items[0].cves, ["CVE-2024-12345"]);
        assert_eq!(items[1].url, "");
        assert!(parse(b"<html></html>", "s", "https://e.com").is_none());

        let (posts, newest) = parse_x(
            &json!({"data": [{"id": "9", "text": "npm &amp; CVE-2025-0001", "author_id": "1", "created_at": "2026-01-01T00:00:00.000Z"}],
                    "includes": {"users": [{"id": "1", "username": "u"}]}, "meta": {"newest_id": "9"}}),
            "x:q",
        );
        assert_eq!((posts[0].title.as_str(), posts[0].url.as_str()), ("npm & CVE-2025-0001", "https://x.com/u/status/9"));
        assert_eq!(newest.as_deref(), Some("9"));
    }

    /// Needs network access: `cargo test live -- --ignored`
    #[test]
    #[ignore]
    fn live_discovery() {
        let c = crate::shared::http::client();
        tauri::async_runtime::block_on(futures::future::join_all(
            ["krebsonsecurity.com", "github.com/nodejs/node", "https://infosec.exchange/@briankrebs"].map(|input| {
                let c = c.clone();
                async move {
                    let Input::Web(url) = interpret(input).unwrap() else { panic!() };
                    let (source, items) = discover(&c, &url).await.unwrap_or_else(|e| panic!("{input}: {e}"));
                    println!("{input} -> {} ({}), {} items", source.name, source.target, items.len());
                    assert!(!source.name.is_empty());
                }
            }),
        ));
        assert!(tauri::async_runtime::block_on(discover(&c, "https://example.com")).is_err());
    }
}
