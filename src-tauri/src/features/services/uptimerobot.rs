//! Status pages built with UptimeRobot. Such a page names its key in a script and loads its monitors from
//! `api/getMonitorList/<key>` on its own address; this reads the same list and sums it up as the page does.
use crate::shared::http::{self, Res};
use crate::shared::model::Service;
use regex::Regex;
use reqwest::Client;
use serde_json::Value;
use std::sync::LazyLock;

/// The host all pages without a domain of their own share: there, only the key in the path tells them apart.
const SHARED: &str = "https://stats.uptimerobot.com";
/// At most this many parts of a long monitor list are read, 30 monitors each.
const MAX_PARTS: u64 = 10;

static KEY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\bpspApiPath\s*=\s*['\x22][^'\x22]*/getMonitorList/([\w-]+)").unwrap());
static TITLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<title[^>]*>([^<]*)</title>").unwrap());

/// Recognizes a page by its HTML: a service without a state yet, whose `feed` is where its monitors are listed.
pub fn recognize(html: &str, origin: &str) -> Option<Service> {
    let key = &KEY.captures(html)?[1];
    let title = TITLE.captures(html).map(|t| t[1].replace("&#039;", "'").replace("&quot;", "\"").replace("&amp;", "&")).unwrap_or_default();
    let title = title.trim();
    let name = title.strip_suffix("Status").or_else(|| title.strip_suffix("status")).unwrap_or(title).trim_end_matches([' ', '-', '|']);
    Some(Service {
        id: format!("uptimerobot:{key}"),
        name: if name.is_empty() { origin.trim_start_matches("https://").to_string() } else { name.to_string() },
        url: if origin == SHARED { format!("{SHARED}/{key}") } else { origin.to_string() },
        feed: format!("{origin}/api/getMonitorList/{key}"),
        ..Default::default()
    })
}

/// Reads the monitors. The first part has the totals; the others are only read to name what is down.
pub async fn read(c: &Client, feed: &str) -> Res<Value> {
    let mut answer = http::get_json_retry(c, feed).await?;
    let down = answer["statistics"]["counts"]["down"].as_u64().unwrap_or(0) as usize;
    for part in 2..=parts(&answer) {
        if down_monitors(&answer).len() >= down {
            break;
        }
        let mut next = http::get_json_retry(c, &format!("{feed}?page={part}")).await?;
        if let (Some(all), Some(more)) = (answer["psp"]["monitors"].as_array_mut(), next["psp"]["monitors"].as_array_mut()) {
            all.append(more);
        }
    }
    Ok(answer)
}

fn parts(answer: &Value) -> u64 {
    let total = answer["psp"]["totalMonitors"].as_u64().unwrap_or(0);
    total.div_ceil(answer["psp"]["perPage"].as_u64().unwrap_or(30).max(1)).min(MAX_PARTS)
}

fn down_monitors(answer: &Value) -> Vec<String> {
    let monitors = answer["psp"]["monitors"].as_array().map(Vec::as_slice).unwrap_or_default();
    monitors.iter().filter(|m| m["statusClass"] == "danger").filter_map(|m| m["name"].as_str()).map(|n| n.trim().to_string()).collect()
}

/// The service with what its monitors say now. None when the answer is no monitor list.
pub fn parse(answer: &Value, page: &Service, now: i64) -> Option<Service> {
    let counts = &answer["statistics"]["counts"];
    let count = |key: &str| counts[key].as_u64();
    let (up, down, paused, total) = (count("up")?, count("down")?, count("paused")?, count("total")?);
    let (status, summary) = if down > 0 && up == 0 && paused == 0 {
        ("critical", "All monitors down".to_string())
    } else if down > 0 {
        ("minor", format!("{down} of {total} monitors down"))
    } else if up > 0 {
        ("ok", "All Systems Operational".to_string())
    } else {
        ("unknown", "Not monitored right now".to_string())
    };
    Some(Service {
        status: status.into(),
        summary,
        affected: down_monitors(answer),
        incidents: vec![],
        maintenance: vec![],
        checked: now,
        reached: now,
        error: None,
        ..page.clone()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const HTML: &str = "<title>Tom &amp; Co Status</title><script>window.pspApiPath = 'https://evil.test/api/getMonitorList/MQWp-Gh_1';</script>";

    fn answer(up: u64, down: u64, paused: u64) -> Value {
        json!({
            "statistics": { "counts": { "up": up, "down": down, "paused": paused, "total": up + down + paused } },
            "psp": { "totalMonitors": 65, "perPage": 30, "monitors": [
                { "name": "API", "statusClass": "danger" }, { "name": "Web", "statusClass": "success" }, { "name": "Old", "statusClass": "black" }
            ] }
        })
    }

    #[test]
    fn recognizes_a_page_and_asks_only_its_own_address() {
        let own = recognize(HTML, "https://status.acme.test").unwrap();
        assert_eq!((own.id.as_str(), own.name.as_str(), own.url.as_str()), ("uptimerobot:MQWp-Gh_1", "Tom & Co", "https://status.acme.test"));
        assert_eq!(own.feed, "https://status.acme.test/api/getMonitorList/MQWp-Gh_1");
        assert_eq!(recognize(HTML, SHARED).unwrap().url, "https://stats.uptimerobot.com/MQWp-Gh_1");
        assert_eq!(recognize(&HTML.replace("Tom &amp; Co ", ""), "https://status.acme.test").unwrap().name, "status.acme.test");
        assert!(recognize("<title>Acme Status</title>", "https://status.acme.test").is_none());
    }

    #[test]
    fn sums_up_the_monitors_as_the_page_does() {
        let page = recognize(HTML, SHARED).unwrap();
        let state = |up, down, paused| {
            let s = parse(&answer(up, down, paused), &page, 9).unwrap();
            (s.status, s.summary)
        };
        assert_eq!(state(8, 0, 1), ("ok".into(), "All Systems Operational".into()));
        assert_eq!(state(7, 1, 0), ("minor".into(), "1 of 8 monitors down".into()));
        assert_eq!(state(0, 2, 1), ("minor".into(), "2 of 3 monitors down".into()));
        assert_eq!(state(0, 3, 0), ("critical".into(), "All monitors down".into()));
        assert_eq!(state(0, 0, 3).0, "unknown", "paused monitors say nothing");
        assert_eq!(state(0, 0, 0).0, "unknown");
        let s = parse(&answer(7, 1, 0), &page, 9).unwrap();
        assert_eq!((s.affected, s.name, s.feed, s.reached), (vec!["API".to_string()], page.name.clone(), page.feed.clone(), 9));
        assert!(parse(&json!({ "error": "PSP not found" }), &page, 9).is_none());
    }

    #[test]
    fn reads_long_lists_in_parts() {
        assert_eq!(parts(&answer(1, 0, 0)), 3);
        assert_eq!(parts(&json!({})), 0);
        assert_eq!(parts(&json!({ "psp": { "totalMonitors": 9000, "perPage": 0 } })), MAX_PARTS);
    }
}
