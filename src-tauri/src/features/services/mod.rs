//! Status pages of services you rely on, such as GitHub or Jira: which are watched, when they are read, and what
//! they report. It reads the public `api/v2/summary.json` that Atlassian Statuspage and incident.io pages share,
//! and the monitor lists of UptimeRobot pages (`uptimerobot.rs`).
//! An outage is no security finding, so it never changes the threat level.
mod uptimerobot;

use crate::shared::http::{self, Res};
use crate::shared::model::{Service, ServiceEvent, State};
use reqwest::{Client, Url};
use serde::Serialize;
use serde_json::Value;

/// How often each status page is read, in seconds. Outages move faster than the hourly check.
const INTERVAL: i64 = 300;

/// Services offered by name. Each address was checked to serve the summary this feature reads.
const CATALOG: &[(&str, &str)] = &[
    ("GitHub", "https://www.githubstatus.com"),
    ("Jira", "https://jira-software.status.atlassian.com"),
    ("Confluence", "https://confluence.status.atlassian.com"),
    ("Bitbucket", "https://bitbucket.status.atlassian.com"),
    ("npm", "https://status.npmjs.org"),
    ("PyPI", "https://status.python.org"),
    ("Cloudflare", "https://www.cloudflarestatus.com"),
    ("Vercel", "https://www.vercel-status.com"),
    ("Netlify", "https://www.netlifystatus.com"),
    ("DigitalOcean", "https://status.digitalocean.com"),
    ("CircleCI", "https://status.circleci.com"),
    ("Sentry", "https://status.sentry.io"),
    ("Linear", "https://linearstatus.com"),
    ("Notion", "https://www.notion-status.com"),
    ("Figma", "https://status.figma.com"),
    ("Claude", "https://status.claude.com"),
    ("OpenAI", "https://status.openai.com"),
];

/// A service that can be added with one click.
#[derive(Debug, Serialize, PartialEq)]
pub struct Suggestion {
    name: &'static str,
    url: &'static str,
}

/// The watched services, and those of the catalog that are not watched yet.
#[derive(Serialize)]
pub struct ServicesView {
    watched: Vec<Service>,
    suggestions: Vec<Suggestion>,
}

/// What the board shows about services.
pub fn view(s: &State) -> ServicesView {
    ServicesView {
        watched: s.services.clone(),
        suggestions: CATALOG.iter().filter(|(_, url)| !s.services.iter().any(|w| w.url == *url)).map(|&(name, url)| Suggestion { name, url }).collect(),
    }
}

/// The address of a status page from what the user entered: a name of the catalog, or a link to any of its pages,
/// without what follows a `?` or `#`.
/// Returns the catalog's name with it, if it is one.
pub fn interpret(input: &str) -> Res<(Option<&'static str>, String)> {
    let input = input.trim();
    if let Some((name, url)) = CATALOG.iter().find(|(name, _)| name.eq_ignore_ascii_case(input)) {
        return Ok((Some(name), url.to_string()));
    }
    let help = "Enter the address of a status page, such as www.githubstatus.com";
    if !input.contains('.') || input.contains(char::is_whitespace) {
        return Err(help.into());
    }
    let link = if input.contains("://") { input.to_string() } else { format!("https://{input}") };
    let url = Url::parse(&link).map_err(|_| help.to_string())?;
    if url.scheme() != "https" {
        return Err("Status pages are only read over https".into());
    }
    let origin = url.origin().ascii_serialization();
    let name = CATALOG.iter().find(|(_, u)| *u == origin).map(|(name, _)| *name);
    Ok((name, format!("{origin}{}", url.path().trim_end_matches('/'))))
}

/// Id, address and feed of the services to read now; all of them when the user asked for a check.
pub fn due(s: &State, now: i64, manual: bool) -> Vec<(String, String, String)> {
    s.services.iter().filter(|w| manual || now - w.checked >= INTERVAL).map(|w| (w.id.clone(), w.url.clone(), w.feed.clone())).collect()
}

/// Reads a status page once. `feed` is where its data is, empty for the summary most pages share.
pub async fn read(c: &Client, url: &str, feed: &str) -> Res<Value> {
    if feed.is_empty() { http::get_json_retry(c, &format!("{url}/api/v2/summary.json")).await } else { uptimerobot::read(c, feed).await }
}

/// Finds out how the page the user entered is built, and reads it. `page` may have a path, which only UptimeRobot's
/// shared host needs.
pub async fn discover(c: &Client, name: Option<&str>, page: &str, now: i64) -> Res<Service> {
    let origin = Url::parse(page).map_err(|e| e.to_string())?.origin().ascii_serialization();
    let host = origin.trim_start_matches("https://");
    // One try: many pages of other kinds answer this with an error, and that is no reason to wait and repeat it.
    if let Ok(summary) = http::get_json(c.get(format!("{origin}/api/v2/summary.json"))).await
        && let Some(service) = parse(&summary, name, &origin, now)
    {
        return Ok(service);
    }
    let html = http::get_text(c.get(page)).await.map_err(|e| format!("{host} {e}"))?;
    let unreadable = || format!("{host} is not a status page the app can read. It has to be built with Atlassian Statuspage, incident.io or UptimeRobot");
    let found = uptimerobot::recognize(&html, &origin).ok_or_else(unreadable)?;
    let answer = uptimerobot::read(c, &found.feed).await.map_err(|e| format!("{host} {e}"))?;
    uptimerobot::parse(&answer, &found, now).ok_or_else(unreadable)
}

/// Turns a page's summary into a service. None when the answer is not such a summary.
pub fn parse(summary: &Value, name: Option<&str>, url: &str, now: i64) -> Option<Service> {
    let text = |v: &Value| v.as_str().unwrap_or_default().trim().to_string();
    let id = summary["page"]["id"].as_str().filter(|id| !id.is_empty())?;
    let status = match summary["status"]["indicator"].as_str()? {
        "none" => "ok",
        known @ ("minor" | "major" | "critical" | "maintenance") => known,
        _ => "unknown",
    };
    let page = text(&summary["page"]["name"]);
    let page = page.strip_suffix(" Status").unwrap_or(&page);
    let host = url.trim_start_matches("https://");
    let list = |key: &str| summary[key].as_array().map(Vec::as_slice).unwrap_or_default();
    let event = |v: &Value| ServiceEvent {
        name: text(&v["name"]),
        // The link comes from the page, so only a web address is taken; the page itself is the way out.
        url: v["shortlink"].as_str().filter(|l| l.starts_with("https://")).unwrap_or(url).to_string(),
        phase: text(&v["status"]).replace('_', " "),
        started: ["started_at", "scheduled_for", "created_at"].iter().find_map(|k| seconds(&v[*k])).unwrap_or(0),
    };
    Some(Service {
        id: id.to_string(),
        name: name.map(str::to_string).unwrap_or_else(|| if page.is_empty() { host.to_string() } else { page.to_string() }),
        url: url.to_string(),
        folder_ids: vec![],
        feed: String::new(),
        status: status.into(),
        summary: text(&summary["status"]["description"]),
        affected: list("components")
            .iter()
            // A group only repeats the state of its parts.
            .filter(|c| c["group"] != true && c["status"].as_str().is_some_and(|s| s != "operational" && s != "under_maintenance"))
            .map(|c| text(&c["name"]))
            .collect(),
        incidents: list("incidents").iter().map(event).collect(),
        maintenance: list("scheduled_maintenances").iter().filter(|m| m["status"] == "in_progress" || m["status"] == "verifying").map(event).collect(),
        checked: now,
        reached: now,
        error: None,
    })
}

fn seconds(v: &Value) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(v.as_str()?).ok().map(|d| d.timestamp())
}

/// Connects a service that is already watched to a project, when the user adds it there again. True if it was
/// watched, so its page need not be looked for.
pub fn connect(s: &mut State, page: &str, folder_id: &str) -> bool {
    let origin = |url: &str| Url::parse(url).map(|u| u.origin().ascii_serialization()).unwrap_or_default();
    // Pages on UptimeRobot's shared host are told apart by their path only.
    let same = |w: &Service| w.url == page || (w.feed.is_empty() && origin(&w.url) == origin(page));
    let Some(service) = s.services.iter_mut().find(|w| !folder_id.is_empty() && same(w)) else { return false };
    if !service.folder_ids.iter().any(|f| f == folder_id) {
        service.folder_ids.push(folder_id.into());
    }
    true
}

/// Sets which projects rely on a service; none is fine.
pub fn set_projects(s: &mut State, id: &str, folder_ids: &[String]) -> Res<()> {
    let known: Vec<String> = s.folders.iter().filter(|f| folder_ids.contains(&f.id)).map(|f| f.id.clone()).collect();
    s.services.iter_mut().find(|w| w.id == id).ok_or("That service is not watched")?.folder_ids = known;
    Ok(())
}

/// Lets go of a project that is no longer monitored. Its services stay watched.
pub fn forget_project(s: &mut State, folder_id: &str) {
    for w in &mut s.services {
        w.folder_ids.retain(|f| f != folder_id);
    }
}

/// Adds a service that was just read. One that is watched already is connected to the new one's projects instead.
pub fn add(s: &mut State, service: Service) -> Res<()> {
    if let Some(w) = s.services.iter_mut().find(|w| w.id == service.id || w.url == service.url)
        && !service.folder_ids.is_empty()
    {
        let new: Vec<String> = service.folder_ids.into_iter().filter(|f| !w.folder_ids.contains(f)).collect();
        w.folder_ids.extend(new);
        return Ok(());
    }
    if s.services.iter().any(|w| w.id == service.id || w.url == service.url) {
        return Err(format!("{} is already watched", service.name));
    }
    s.services.push(service);
    Ok(())
}

/// Stops watching a service.
pub fn remove(s: &mut State, id: &str) {
    s.services.retain(|w| w.id != id);
}

/// Takes over what a page answered. When it could not be read, the last known state stays, marked with the error.
/// A service that was removed meanwhile stays removed.
pub fn apply(s: &mut State, id: &str, answer: Res<Value>, now: i64) {
    let Some(old) = s.services.iter_mut().find(|w| w.id == id) else { return };
    let read = answer.and_then(|v| {
        let new = if old.feed.is_empty() { parse(&v, Some(&old.name), &old.url, now) } else { uptimerobot::parse(&v, old, now) };
        new.ok_or_else(|| "sent an unreadable response".into())
    });
    match read {
        // The id stays the one it was added with, so the window keeps its rows.
        Ok(new) => *old = Service { id: old.id.clone(), folder_ids: std::mem::take(&mut old.folder_ids), ..new },
        Err(e) => {
            old.checked = now;
            old.error = Some(e);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_service_can_have_no_project_or_several() {
        let folder = |id: &str| crate::shared::model::Folder { id: id.into(), ..Default::default() };
        let mut s = State { folders: vec![folder("a"), folder("b")], ..Default::default() };
        let service = parse(&summary("none"), None, "https://status.acme.test", 1).unwrap();
        add(&mut s, service.clone()).unwrap();
        assert!(add(&mut s, service.clone()).is_err(), "already watched, and no project to connect");
        assert!(!connect(&mut s, "https://status.acme.test", ""));
        assert!(!connect(&mut s, "https://other.test", "a"));
        assert!(connect(&mut s, "https://status.acme.test/incidents", "a"));
        add(&mut s, Service { folder_ids: vec!["a".into(), "b".into()], ..service }).unwrap();
        assert_eq!((s.services.len(), s.services[0].folder_ids.clone()), (1, vec!["a".to_string(), "b".into()]));
        apply(&mut s, "p1", Ok(summary("minor")), 2);
        assert_eq!((s.services[0].status.as_str(), s.services[0].folder_ids.len()), ("minor", 2), "a new answer keeps its projects");
        forget_project(&mut s, "a");
        assert_eq!(s.services[0].folder_ids, ["b"]);
        set_projects(&mut s, "p1", &["a".into(), "gone".into()]).unwrap();
        assert_eq!(s.services[0].folder_ids, ["a"]);
        assert!(set_projects(&mut s, "nope", &[]).is_err());
    }

    fn summary(indicator: &str) -> Value {
        json!({
            "page": { "id": "p1", "name": "Acme Status" },
            "status": { "indicator": indicator, "description": "Partial System Outage" },
            "components": [
                { "name": "API", "status": "partial_outage", "group": false },
                { "name": "Everything", "status": "partial_outage", "group": true },
                { "name": "Docs", "status": "operational" },
                { "name": "Sweden", "status": "under_maintenance" }
            ],
            "incidents": [
                { "name": "API errors", "status": "investigating", "shortlink": "https://stspg.io/x", "started_at": "2026-12-22T16:30:56.515Z" },
                { "name": "Slow pages", "status": "identified", "shortlink": "javascript:alert(1)" }
            ],
            "scheduled_maintenances": [
                { "name": "Database upgrade", "status": "in_progress", "scheduled_for": "2026-12-22T16:00:00Z" },
                { "name": "Next month", "status": "scheduled" }
            ]
        })
    }

    #[test]
    fn reads_a_summary() {
        let w = parse(&summary("major"), None, "https://status.acme.test", 50).unwrap();
        assert_eq!((w.id.as_str(), w.name.as_str(), w.status.as_str(), w.summary.as_str()), ("p1", "Acme", "major", "Partial System Outage"));
        assert_eq!(w.affected, ["API"]);
        assert_eq!(
            (w.incidents[0].url.as_str(), w.incidents[0].phase.as_str(), w.incidents[0].started),
            ("https://stspg.io/x", "investigating", 1_797_957_056)
        );
        assert_eq!(w.incidents[1].url, "https://status.acme.test", "only web links are taken from the page");
        assert_eq!(w.maintenance.iter().map(|m| (m.name.as_str(), m.phase.as_str())).collect::<Vec<_>>(), [("Database upgrade", "in progress")]);
        assert_eq!((w.checked, w.reached, w.error), (50, 50, None));
    }

    #[test]
    fn never_takes_an_unknown_answer_for_a_working_service() {
        assert_eq!(parse(&summary("none"), None, "https://a.test", 1).unwrap().status, "ok");
        assert_eq!(parse(&summary("purple"), None, "https://a.test", 1).unwrap().status, "unknown");
        assert!(parse(&json!({ "page": { "id": "p" } }), None, "https://a.test", 1).is_none());
        assert!(parse(&json!([]), None, "https://a.test", 1).is_none());
        let bare = json!({ "page": { "id": "p" }, "status": { "indicator": "none" } });
        assert_eq!(parse(&bare, None, "https://a.test", 1).unwrap().name, "a.test");
    }

    #[test]
    fn understands_names_and_links() {
        assert_eq!(interpret(" github "), Ok((Some("GitHub"), "https://www.githubstatus.com".into())));
        assert_eq!(interpret("https://www.githubstatus.com/history?page=2"), Ok((Some("GitHub"), "https://www.githubstatus.com/history".into())));
        assert_eq!(interpret("stats.uptimerobot.com/MQWpGhqM#x"), Ok((None, "https://stats.uptimerobot.com/MQWpGhqM".into())));
        assert_eq!(interpret("status.acme.test/"), Ok((None, "https://status.acme.test".into())));
        for bad in ["", "unknown", "two words.com", "http://status.acme.test", "file:///etc/hosts.txt"] {
            assert!(interpret(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn reads_each_page_every_five_minutes() {
        let mut s = State { services: vec![parse(&summary("none"), None, "https://a.test", 1000).unwrap()], ..Default::default() };
        assert!(due(&s, 1299, false).is_empty());
        assert_eq!(due(&s, 1299, true).len(), 1);
        assert_eq!(due(&s, 1300, false), [("p1".to_string(), "https://a.test".to_string(), String::new())]);
        remove(&mut s, "p1");
        assert!(due(&s, 1300, true).is_empty());
    }

    #[test]
    fn keeps_the_last_known_state_when_a_page_fails() {
        let mut s = State::default();
        add(&mut s, parse(&summary("major"), Some("Mine"), "https://a.test", 10).unwrap()).unwrap();
        assert!(add(&mut s, parse(&summary("none"), None, "https://b.test", 10).unwrap()).unwrap_err().contains("already watched"));
        apply(&mut s, "p1", Err("timed out".into()), 20);
        let w = &s.services[0];
        assert_eq!((w.status.as_str(), w.checked, w.reached, w.error.as_deref()), ("major", 20, 10, Some("timed out")));
        apply(&mut s, "p1", Ok(json!({})), 30);
        assert!(s.services[0].error.is_some());
        apply(&mut s, "p1", Ok(summary("none")), 40);
        let w = &s.services[0];
        assert_eq!((w.name.as_str(), w.status.as_str(), w.reached, w.error.as_deref()), ("Mine", "ok", 40, None));
        apply(&mut s, "gone", Ok(summary("none")), 50);
        assert_eq!(s.services.len(), 1);
    }

    #[test]
    fn reads_an_uptimerobot_page_as_one() {
        let page =
            Service { id: "uptimerobot:k".into(), name: "Acme".into(), url: "https://a.test".into(), feed: "https://a.test/f".into(), ..Default::default() };
        let mut s = State { services: vec![page], ..Default::default() };
        assert_eq!(due(&s, 1000, false)[0].2, "https://a.test/f");
        let monitors = json!({ "statistics": { "counts": { "up": 1, "down": 1, "paused": 0, "total": 2 } }, "psp": { "monitors": [{ "name": "API", "statusClass": "danger" }] } });
        apply(&mut s, "uptimerobot:k", Ok(monitors), 1000);
        assert_eq!((s.services[0].status.as_str(), s.services[0].affected.as_slice()), ("minor", ["API".to_string()].as_slice()));
        // A summary of another kind is no answer to take for a working service.
        apply(&mut s, "uptimerobot:k", Ok(summary("none")), 2000);
        assert_eq!((s.services[0].status.as_str(), s.services[0].error.is_some()), ("minor", true));
    }

    #[test]
    #[ignore = "needs the network"]
    fn live_discovers_each_kind_of_page() {
        let c = http::client();
        let find = |page: &str| tauri::async_runtime::block_on(discover(&c, None, page, 1));
        assert_eq!(find("https://www.githubstatus.com/history").unwrap().feed, "");
        // UptimeRobot's own page, on its own domain and on the shared host.
        let own = find("https://status.uptimerobot.com").unwrap();
        assert_eq!((own.name.as_str(), own.url.as_str()), ("UptimeRobot", "https://status.uptimerobot.com"));
        assert_ne!(own.status, "unknown");
        let shared = find("https://stats.uptimerobot.com/MQWpGhqM").unwrap();
        assert_eq!((shared.id, shared.url.as_str()), (own.id, "https://stats.uptimerobot.com/MQWpGhqM"));
        assert!(find("https://example.com").unwrap_err().contains("not a status page the app can read"));
    }

    #[test]
    fn suggests_what_is_not_watched() {
        let all = view(&State::default()).suggestions.len();
        let s = State { services: vec![Service { url: CATALOG[0].1.into(), ..Default::default() }], ..Default::default() };
        let v = view(&s);
        assert_eq!((v.watched.len(), v.suggestions.len()), (1, all - 1));
        assert!(v.suggestions.iter().all(|x| x.name != "GitHub"));
    }

    #[test]
    #[ignore = "needs the network"]
    fn live_catalog_pages_serve_a_summary() {
        let c = http::client();
        let pages = CATALOG.iter().map(|(name, url)| {
            let c = c.clone();
            async move { (name, read(&c, url, "").await.map(|v| parse(&v, Some(name), url, 1))) }
        });
        for (name, r) in tauri::async_runtime::block_on(futures::future::join_all(pages)) {
            assert!(matches!(r, Ok(Some(_))), "{name}: {r:?}");
        }
    }
}
