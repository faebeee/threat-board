//! The user's own web addresses (README "Your endpoints"): whether they are up, when their certificate ends, and
//! what their setup gives away. Only addresses the user added and said are theirs are asked, with plain GET
//! requests that change nothing. What an exposed file holds is never kept.
mod audit;
mod certificate;
mod probe;

pub use audit::{audit, risks};
pub use probe::{Answer, client, probe};

use crate::shared::http::Res;
use crate::shared::model::*;
use reqwest::Url;
use serde::Deserialize;

/// How often each address is asked whether it is up, in seconds.
const INTERVAL: i64 = 300;
/// How soon it is asked again after a failure, to tell an outage from a hiccup.
const RETRY: i64 = 60;
/// How often its setup is looked at.
const AUDIT_INTERVAL: i64 = 86_400;

/// What the user enters to add an address.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Input {
    pub url: String,
    pub folder_id: String,
    pub name: String,
    pub expect_status: u16,
    pub expect_text: String,
    /// The user confirmed that the address is theirs to check.
    pub own: bool,
}

/// Adds an address and returns its id. It is checked right after.
pub fn add(s: &mut State, input: Input) -> Res<String> {
    let text = input.url.trim();
    let help = "Enter a web address, such as https://shop.example.com";
    if text.is_empty() || text.contains(char::is_whitespace) {
        return Err(help.into());
    }
    let link = if text.contains("://") { text.to_string() } else { format!("https://{text}") };
    let mut url = Url::parse(&link).map_err(|_| help.to_string())?;
    if !matches!(url.scheme(), "https" | "http") || url.host_str().is_none() {
        return Err(help.into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Leave the user name and password out of the address: it is kept in plain text".into());
    }
    if !input.own {
        return Err("Confirm that this address is yours, or that you may check it".into());
    }
    if !s.folders.iter().any(|f| f.id == input.folder_id) {
        return Err("Choose the project this address belongs to".into());
    }
    if input.expect_status != 0 && !(100..600).contains(&input.expect_status) {
        return Err("Enter a status between 100 and 599, or leave it empty".into());
    }
    url.set_fragment(None);
    let id = url.to_string();
    if s.endpoints.iter().any(|e| e.id == id) {
        return Err("This address is already watched".into());
    }
    let name = if input.name.trim().is_empty() { url.host_str().unwrap_or_default().to_string() } else { input.name.trim().to_string() };
    s.endpoints.push(Endpoint {
        id: id.clone(),
        name,
        url: id.clone(),
        folder_id: input.folder_id,
        expect_status: input.expect_status,
        expect_text: input.expect_text.trim().into(),
        ..Default::default()
    });
    Ok(id)
}

/// Stops watching an address.
pub fn remove(s: &mut State, id: &str) {
    s.endpoints.retain(|e| e.id != id);
}

/// The addresses to ask now whether they are up; all of them when the user asked for a check.
pub fn due(s: &State, now: i64, manual: bool) -> Vec<Endpoint> {
    // A minute's slack, as the clock that asks ticks once a minute.
    let wait = |e: &Endpoint| if e.fails == 1 { RETRY - 10 } else { INTERVAL - 10 };
    s.endpoints.iter().filter(|e| manual || now - e.checked >= wait(e)).cloned().collect()
}

/// The addresses whose setup should be looked at now.
pub fn audits_due(s: &State, now: i64, manual: bool) -> Vec<Endpoint> {
    s.endpoints.iter().filter(|e| manual || now - e.audited >= AUDIT_INTERVAL).cloned().collect()
}

/// Why an answer is not the one that was asked for.
fn problem(e: &Endpoint, a: &Answer) -> Option<String> {
    let status_ok = if e.expect_status == 0 { (200..400).contains(&a.status) } else { a.status == e.expect_status };
    if !status_ok {
        return Some(format!("answered with status {}", a.status));
    }
    (!e.expect_text.is_empty() && !a.body.contains(&e.expect_text)).then(|| "answered without the expected text".to_string())
}

/// Takes over what an address answered. Returns what to tell the user when it went down or came back: it counts as
/// down from the second failure in a row, so a single dropped request is no alarm.
pub fn apply(s: &mut State, id: &str, answer: Res<Answer>, now: i64) -> Option<String> {
    let notify = s.settings.notifications;
    let e = s.endpoints.iter_mut().find(|e| e.id == id)?;
    e.checked = now;
    let error = match &answer {
        Ok(a) => {
            e.latency = a.millis;
            if a.cert_expires > 0 {
                e.cert_expires = a.cert_expires;
            }
            problem(e, a)
        }
        Err(why) => Some(why.clone()),
    };
    e.fails = if error.is_some() { e.fails + 1 } else { 0 };
    let before = e.status.clone();
    let status = match e.fails {
        0 => "ok",
        1 => before.as_str(),
        _ => "down",
    };
    let text = match (before.as_str(), status) {
        (a, b) if a == b => None,
        (_, "down") => Some(format!("{} is down: {}", e.name, error.as_deref().unwrap_or_default())),
        ("down", _) => Some(format!("{} is up again", e.name)),
        _ => None,
    };
    if before != status {
        e.since = now;
        e.status = status.to_string();
    }
    e.error = error;
    text.filter(|_| notify)
}

/// Takes over what a look at the setup found. When it could not look, the earlier findings stay.
pub fn apply_audit(s: &mut State, id: &str, found: Res<Vec<EndpointIssue>>, now: i64) {
    if let (Some(e), Ok(issues)) = (s.endpoints.iter_mut().find(|e| e.id == id), found) {
        e.issues = issues;
        e.audited = now;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> State {
        State { folders: vec![Folder { id: "f".into(), ..Default::default() }], ..Default::default() }
    }

    fn input(url: &str) -> Input {
        Input { url: url.into(), folder_id: "f".into(), own: true, ..Default::default() }
    }

    fn answer(status: u16, body: &str) -> Res<Answer> {
        Ok(Answer { status, body: body.into(), millis: 12, ..Default::default() })
    }

    #[test]
    fn adds_only_addresses_that_may_be_checked() {
        let mut s = state();
        assert_eq!(add(&mut s, input("shop.acme.test/health#x")).unwrap(), "https://shop.acme.test/health");
        assert_eq!(s.endpoints[0].name, "shop.acme.test");
        assert!(add(&mut s, input("https://shop.acme.test/health")).unwrap_err().contains("already"));
        assert!(add(&mut s, Input { own: false, ..input("a.test") }).unwrap_err().contains("yours"));
        assert!(add(&mut s, Input { folder_id: "x".into(), ..input("a.test") }).unwrap_err().contains("project"));
        assert!(add(&mut s, Input { expect_status: 7, ..input("a.test") }).is_err());
        for bad in ["", "two words", "ftp://a.test", "https://me:pw@a.test"] {
            assert!(add(&mut s, input(bad)).is_err(), "{bad}");
        }
        remove(&mut s, "https://shop.acme.test/health");
        assert!(s.endpoints.is_empty());
    }

    #[test]
    fn reports_an_outage_after_the_second_failure_and_the_recovery() {
        let mut s = state();
        let id = add(&mut s, input("a.test")).unwrap();
        assert_eq!(apply(&mut s, &id, answer(200, ""), 1000), None);
        assert_eq!((s.endpoints[0].status.as_str(), s.endpoints[0].latency), ("ok", 12));
        assert_eq!(apply(&mut s, &id, Err("timed out".into()), 1300), None);
        assert_eq!(s.endpoints[0].status, "ok", "one failure may be a hiccup");
        assert_eq!(due(&s, 1330, false).len(), 0);
        assert_eq!(due(&s, 1360, false).len(), 1, "asked again soon");
        assert_eq!(apply(&mut s, &id, answer(503, ""), 1360).unwrap(), "a.test is down: answered with status 503");
        assert_eq!(apply(&mut s, &id, answer(503, ""), 1700), None);
        assert_eq!(s.endpoints[0].since, 1360);
        s.settings.notifications = false;
        assert_eq!(apply(&mut s, &id, answer(200, ""), 2000), None);
        assert_eq!(s.endpoints[0].status, "ok");
    }

    #[test]
    fn checks_the_expected_status_and_text() {
        let e = Endpoint { expect_status: 401, expect_text: "sign in".into(), ..Default::default() };
        let a = |status, body: &str| answer(status, body).unwrap();
        assert_eq!(problem(&e, &a(401, "please sign in")), None);
        assert_eq!(problem(&e, &a(200, "sign in")).unwrap(), "answered with status 200");
        assert_eq!(problem(&e, &a(401, "")).unwrap(), "answered without the expected text");
        assert_eq!(problem(&Endpoint::default(), &a(302, "")), None);
    }

    #[test]
    fn keeps_findings_when_it_cannot_look_again() {
        let mut s = state();
        let id = add(&mut s, input("a.test")).unwrap();
        assert_eq!(audits_due(&s, 100_000, false).len(), 1);
        apply_audit(&mut s, &id, Ok(vec![EndpointIssue { rule: "git".into(), what: "/.git/HEAD".into() }]), 100_000);
        apply_audit(&mut s, &id, Err("timed out".into()), 200_000);
        assert_eq!((s.endpoints[0].issues.len(), s.endpoints[0].audited), (1, 100_000));
        assert!(audits_due(&s, 100_100, false).is_empty() && audits_due(&s, 100_100, true).len() == 1);
    }
}
