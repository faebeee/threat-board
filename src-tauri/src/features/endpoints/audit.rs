//! What an address gives away to anyone who asks: files that should not be public, missing protections, cookies
//! and cross-origin access. Every request is a plain GET for a well-known path. Contents are only compared with
//! what such a file looks like, and dropped.
use super::probe::{Answer, probe, send};
use crate::shared::findings::AddRisk;
use crate::shared::http::Res;
use crate::shared::model::*;
use crate::shared::text::{day, plural};
use regex::Regex;
use reqwest::{Client, Url};
use std::sync::LazyLock;

/// An origin that no site trusts on purpose.
const STRANGER: &str = "https://threat-board-check.invalid";
/// Scripts of a page whose source map is looked for.
const MAX_SCRIPTS: usize = 3;
/// Days before its end at which a certificate becomes a risk.
const CERT_DAYS: i64 = 21;

/// Words a hosting service shows for a name that points to it but that nobody has claimed there.
const UNCLAIMED: &[(&str, &str)] = &[
    ("There isn't a GitHub Pages site here.", "GitHub Pages"),
    ("herokucdn.com/error-pages/no-such-app.html", "Heroku"),
    ("<Code>NoSuchBucket</Code>", "Amazon S3"),
    ("Fastly error: unknown domain", "Fastly"),
    ("The specified bucket does not exist", "a storage bucket"),
    ("Sorry, this shop is currently unavailable.", "Shopify"),
];

fn is_html(a: &Answer) -> bool {
    a.header("content-type").contains("html") || a.body.trim_start().starts_with('<')
}

/// Paths that should never be public, and how to tell the real file from a page that answers to everything.
fn exposed(rule: &str, a: &Answer) -> bool {
    static ENV: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^\s*(?:export\s+)?[A-Z][A-Z0-9_]{2,}\s*=\s*\S").unwrap());
    let b = &a.body;
    a.status == 200
        && match rule {
            "git" => b.starts_with("ref: refs/") || (b.trim().len() == 40 && b.trim().bytes().all(|c| c.is_ascii_hexdigit())),
            "env" => !is_html(a) && ENV.is_match(b),
            "actuator" => b.contains("\"propertySources\""),
            "server-status" => b.contains("Apache Server Status"),
            "pprof" => b.contains("/debug/pprof/") && b.contains("goroutine"),
            "phpinfo" => b.contains("phpinfo()") && b.contains("PHP Version"),
            _ => false,
        }
}

const PATHS: &[(&str, &str)] = &[
    ("git", "/.git/HEAD"),
    ("env", "/.env"),
    ("env", "/.env.production"),
    ("actuator", "/actuator/env"),
    ("server-status", "/server-status"),
    ("pprof", "/debug/pprof/"),
    ("phpinfo", "/phpinfo.php"),
];

/// Protections a page does not ask the browser for.
fn missing_headers(a: &Answer, https: bool) -> Vec<&'static str> {
    let csp = a.header("content-security-policy");
    let mut out = vec![];
    if https && a.header("strict-transport-security").is_empty() {
        out.push("Strict-Transport-Security");
    }
    // The others protect pages; an API's JSON is not shown as one.
    if is_html(a) {
        if csp.is_empty() {
            out.push("Content-Security-Policy");
        }
        if a.header("x-frame-options").is_empty() && !csp.contains("frame-ancestors") {
            out.push("X-Frame-Options");
        }
        if a.header("x-content-type-options").is_empty() {
            out.push("X-Content-Type-Options");
        }
    }
    out
}

/// Names of cookies that look like a sign-in and can be read by scripts or sent without encryption.
fn weak_cookies(a: &Answer, https: bool) -> Vec<String> {
    static SESSION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)sess|auth|token|jwt|(?:^|[._-])sid$").unwrap());
    let values = a.headers.get_all("set-cookie").iter().filter_map(|v| v.to_str().ok());
    values
        .filter_map(|c| {
            let name = c.split('=').next()?.trim();
            // A token against forged requests has to be readable by the page's scripts.
            let l = name.to_lowercase();
            if !SESSION.is_match(name) || l.contains("csrf") || l.contains("xsrf") {
                return None;
            }
            let has = |flag: &str| c.split(';').skip(1).any(|p| p.trim().eq_ignore_ascii_case(flag));
            let lacks: Vec<&str> = [("HttpOnly", true), ("Secure", https)].iter().filter(|(f, wanted)| *wanted && !has(f)).map(|(f, _)| *f).collect();
            (!lacks.is_empty()).then(|| format!("{name} without {}", lacks.join(" and ")))
        })
        .collect()
}

/// Addresses of the page's own scripts, as far as they are on the same host.
fn scripts(page: &Url, body: &str) -> Vec<Url> {
    static SRC: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"<script[^>]+src=["']([^"']+\.m?js)["']"#).unwrap());
    SRC.captures_iter(body).filter_map(|c| page.join(&c[1]).ok()).filter(|u| u.host_str() == page.host_str()).take(MAX_SCRIPTS).collect()
}

/// Whether a host is only reachable on this computer or in a private network.
fn is_local(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default().trim_matches(['[', ']']);
    match host.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V4(ip)) => ip.is_private() || ip.is_loopback() || ip.is_link_local(),
        Ok(std::net::IpAddr::V6(ip)) => ip.is_loopback() || ip.is_unique_local(),
        Err(_) => host == "localhost" || !host.contains('.') || [".local", ".localhost", ".internal"].iter().any(|e| host.ends_with(e)),
    }
}

/// Looks at the setup of one address. An error means that it did not answer, so nothing is known.
pub async fn audit(c: &Client, address: &str) -> Res<Vec<EndpointIssue>> {
    let url = Url::parse(address).map_err(|e| e.to_string())?;
    let https = url.scheme() == "https";
    let page = send(c.get(url.clone()).header("Origin", STRANGER)).await?;
    let mut out = vec![];
    let mut add = |rule: &str, what: String| out.push(EndpointIssue { rule: rule.into(), what });

    if let Some((_, host)) = UNCLAIMED.iter().find(|(mark, _)| page.status >= 400 && page.body.contains(mark)) {
        add("takeover", host.to_string());
        // The page is the hosting service's own; its setup is not yours.
        return Ok(out);
    }
    let answers = futures::future::join_all(PATHS.iter().map(|(rule, path)| {
        let target = url.join(path);
        async move {
            (
                *rule,
                *path,
                match target {
                    Ok(u) => probe(c, u.as_str()).await.ok(),
                    Err(_) => None,
                },
            )
        }
    }))
    .await;
    for (rule, path, answer) in answers {
        if answer.is_some_and(|a| exposed(rule, &a)) {
            add(rule, path.into());
        }
    }
    for script in scripts(&url, &page.body) {
        let map = format!("{}.map", script.as_str());
        if let Ok(a) = probe(c, &map).await
            && a.status == 200
            && a.body.trim_start().starts_with('{')
            && a.body.contains("\"mappings\"")
        {
            add("source-map", format!("{}.map", script.path()));
            break;
        }
    }
    let missing = missing_headers(&page, https);
    if !missing.is_empty() && page.status < 400 && !is_local(&url) {
        add("headers", missing.join(", "));
    }
    for cookie in weak_cookies(&page, https) {
        add("cookie", cookie);
    }
    if page.header("access-control-allow-origin") == STRANGER && page.header("access-control-allow-credentials") == "true" {
        add("cors", "Access-Control-Allow-Origin".into());
    }
    if !https && !is_local(&url) {
        add("http", url.host_str().unwrap_or_default().into());
    }
    Ok(out)
}

/// (severity, title, detail, advice, link) of a finding on the endpoint `name`.
fn explain(rule: &str, what: &str, name: &str) -> Option<(&'static str, String, String, &'static str, &'static str)> {
    let r = |severity, title: String, detail: &str, advice, url| Some((severity, title, detail.to_string(), advice, url));
    const EXPOSED: &str = "https://owasp.org/www-project-web-security-testing-guide/";
    const HEADERS: &str = "https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html";
    match rule {
        "env" => r(
            "critical",
            format!("{name} serves {what}"),
            "Anyone can download the environment file, with the passwords and keys in it.",
            "Take the file off the server or block it now, then replace every secret in it: assume that it was read. Such paths are scanned all the time.",
            EXPOSED,
        ),
        "git" => r(
            "critical",
            format!("{name} serves its git repository ({what})"),
            "Anyone can rebuild your source code and its whole history from this folder, with every secret that was ever committed.",
            "Block /.git on the web server or deploy without the folder, then replace secrets that are in the history.",
            EXPOSED,
        ),
        "actuator" => r(
            "high",
            format!("{name} shows its configuration ({what})"),
            "The Spring Boot actuator shows environment variables and settings to anyone.",
            "Expose only the health endpoint (management.endpoints.web.exposure.include=health) and require sign-in for the rest.",
            "https://docs.spring.io/spring-boot/reference/actuator/endpoints.html",
        ),
        "server-status" => r(
            "moderate",
            format!("{name} shows its server status ({what})"),
            "The page lists current requests with their addresses and callers.",
            "Allow it only from your own network (Require local).",
            EXPOSED,
        ),
        "pprof" => r(
            "moderate",
            format!("{name} shows its profiler ({what})"),
            "Anyone can read memory profiles, which can hold secrets, and slow the server down by asking for them.",
            "Serve pprof on a separate port that only you can reach.",
            "https://pkg.go.dev/net/http/pprof",
        ),
        "phpinfo" => {
            r("moderate", format!("{name} shows phpinfo ({what})"), "The page lists versions, paths and environment variables.", "Delete the file.", EXPOSED)
        }
        "source-map" => r(
            "low",
            format!("{name} publishes source maps"),
            &format!("{what} lets anyone read the original source code of your frontend, comments included."),
            "Leave source maps out of the deployment, or upload them only to your error tracker.",
            EXPOSED,
        ),
        "headers" => r(
            "low",
            format!("{name} sends no {}", if what.contains(", ") { "protective headers" } else { what }),
            &format!(
                "Missing: {what}. They tell the browser to insist on https, to load scripts only from where you allow, and not to show the page inside another site."
            ),
            "Set them on the web server or CDN. Start a Content-Security-Policy in report-only mode.",
            HEADERS,
        ),
        "cookie" => r(
            "moderate",
            format!("{name} sets a cookie that can be stolen: {what}"),
            "The cookie looks like a sign-in. Without HttpOnly an injected script can read it; without Secure it can travel unencrypted.",
            "Set HttpOnly, Secure and SameSite on it.",
            "https://developer.mozilla.org/en-US/docs/Web/Security/Practical_implementation_guides/Cookies",
        ),
        "cors" => r(
            "high",
            format!("{name} lets any website act for its users"),
            "It allows every origin that asks, together with cookies. A website a signed-in user visits can read their data and act in their name.",
            "Allow only the origins you know, from a fixed list.",
            "https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS",
        ),
        "http" => r(
            "moderate",
            format!("{name} is watched over plain http"),
            "Others on the network path can read and change what is sent to this address.",
            "Serve it over https, send http there with a redirect, and watch the https address.",
            HEADERS,
        ),
        "takeover" => r(
            "high",
            format!("{name} can be taken over at {what}"),
            &format!("The name points to {what}, but nobody has claimed it there. Someone else can, and then serve their own pages under your name."),
            "Remove the DNS record, or claim the name at the hosting service again.",
            "https://developer.mozilla.org/en-US/docs/Web/Security/Subdomain_takeovers",
        ),
        _ => None,
    }
}

/// What is wrong with the setup of the addresses of one project, and certificates that end soon.
pub fn risks(s: &State, f: &Folder, now: i64, add: &mut AddRisk) {
    for e in s.endpoints.iter().filter(|e| e.folder_id == f.id) {
        for i in &e.issues {
            if let Some((severity, title, detail, advice, url)) = explain(&i.rule, &i.what, &e.name) {
                add(
                    "endpoint",
                    format!("{}:{}:{}", i.rule, e.id, i.what),
                    severity,
                    title,
                    format!("{detail} Checked at {}.", e.url),
                    advice.into(),
                    vec![],
                    url.into(),
                );
            }
        }
        let left = (e.cert_expires - now).div_euclid(86_400);
        if e.cert_expires > 0 && left < CERT_DAYS {
            let title = if left < 0 {
                format!("The certificate of {} has expired", e.name)
            } else {
                format!("The certificate of {} ends in {}", e.name, plural(left as usize, "day", "days"))
            };
            add(
                "endpoint",
                format!("certificate:{}", e.id),
                if left < 7 { "high" } else { "moderate" },
                title,
                format!(
                    "It is valid until {}. After that browsers and apps refuse to connect. Certificates that renew themselves do so about 30 days before, so the renewal has probably failed.",
                    day(e.cert_expires)
                ),
                "Check the renewal job or the certificate settings of your host, and renew it now.".into(),
                vec![],
                e.url.clone(),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::probe::{client, server};
    use super::*;
    use tauri::async_runtime::block_on;

    fn rules(address: &str) -> Vec<(String, String)> {
        block_on(audit(&client(), address)).unwrap().into_iter().map(|i| (i.rule, i.what)).collect()
    }

    #[test]
    fn finds_what_is_exposed() {
        let url = server::start(|path| match path {
            "/" => server::response(
                "200 OK",
                &format!(
                    "Content-Type: text/html\r\nSet-Cookie: session_id=abc; Path=/\r\nSet-Cookie: XSRF-TOKEN=1\r\nAccess-Control-Allow-Origin: {STRANGER}\r\nAccess-Control-Allow-Credentials: true\r\n"
                ),
                "<script src=\"/app.js\"></script><script src=\"https://cdn.test/x.js\"></script>",
            ),
            "/.git/HEAD" => server::response("200 OK", "", "ref: refs/heads/main\n"),
            "/.env" => server::response("200 OK", "", "DB_PASSWORD=x1\n"),
            "/app.js.map" => server::response("200 OK", "", "{\"version\":3,\"mappings\":\"\"}"),
            _ => server::response("404 Not Found", "", ""),
        });
        let want = [
            ("git", "/.git/HEAD"),
            ("env", "/.env"),
            ("source-map", "/app.js.map"),
            ("cookie", "session_id without HttpOnly"),
            ("cors", "Access-Control-Allow-Origin"),
        ];
        assert_eq!(rules(&url), want.map(|(a, b)| (a.to_string(), b.to_string())));
    }

    #[test]
    fn is_not_fooled_by_a_page_that_answers_to_everything() {
        let url = server::start(|_| server::response("200 OK", "Content-Type: text/html\r\n", "<html>APP_KEY=1 ref: refs/ phpinfo()</html>"));
        assert!(rules(&url).is_empty());
        assert!(block_on(audit(&client(), "http://127.0.0.1:9/")).is_err());
    }

    #[test]
    fn finds_a_name_nobody_claimed() {
        let url = server::start(|_| server::response("404 Not Found", "", "<p>There isn't a GitHub Pages site here.</p>"));
        assert_eq!(rules(&url), [("takeover".to_string(), "GitHub Pages".to_string())]);
    }

    #[test]
    fn lists_missing_headers_for_pages_only() {
        let mut a = Answer { status: 200, body: "<html>".into(), ..Default::default() };
        assert_eq!(missing_headers(&a, true).len(), 4);
        a.headers.insert("content-security-policy", "frame-ancestors 'none'".parse().unwrap());
        assert_eq!(missing_headers(&a, false), ["X-Content-Type-Options"]);
        assert_eq!(missing_headers(&Answer { body: "{}".into(), ..Default::default() }, true), ["Strict-Transport-Security"]);
        assert!(is_local(&Url::parse("http://192.168.1.4").unwrap()) && is_local(&Url::parse("http://api:80").unwrap()));
        assert!(!is_local(&Url::parse("https://acme.com").unwrap()));
    }

    #[test]
    fn words_findings_and_ending_certificates() {
        let issue = |rule: &str| EndpointIssue { rule: rule.into(), what: "x".into() };
        let all = ["env", "git", "actuator", "server-status", "pprof", "phpinfo", "source-map", "headers", "cookie", "cors", "http", "takeover"];
        let f = Folder { id: "f".into(), ..Default::default() };
        let mut e =
            Endpoint { id: "https://a.test/".into(), name: "a.test".into(), folder_id: "f".into(), issues: all.map(issue).to_vec(), ..Default::default() };
        let run = |e: &Endpoint| {
            let s = State { endpoints: vec![e.clone(), Endpoint { folder_id: "other".into(), ..e.clone() }], ..Default::default() };
            let mut got = vec![];
            risks(&s, &f, 1_000_000, &mut |_, _, severity, title, _, _, _, _| got.push((severity, title)));
            got
        };
        assert_eq!(run(&e).len(), all.len());
        e.issues.clear();
        e.cert_expires = 1_000_000 + 5 * 86_400;
        assert_eq!(run(&e), [("high", "The certificate of a.test ends in 5 days".to_string())]);
        e.cert_expires = 1_000_000 + 60 * 86_400;
        assert!(run(&e).is_empty());
    }
}
