//! Asks the extension marketplaces about installed editor extensions: is each one still listed, is its
//! publisher verified, and how many people use it. Only the extension ids are sent, and only when the user
//! turned this on.
use crate::shared::http::{Res, explain, get_json};
use crate::shared::model::{Listing, now};
use futures::StreamExt;
use reqwest::Client;
use serde_json::{Value, json};
use std::collections::HashMap;

const VSCODE: &str = "https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery";
const OPEN_VSX: &str = "https://open-vsx.org/api";
/// Ids per request to the VS Code Marketplace.
const BATCH: usize = 50;
/// IncludeStatistics | IncludeLatestVersionOnly | IncludeVersions
const FLAGS: u32 = 0x100 | 0x200 | 0x1;
/// Under this many installs an unverified publisher is called little-known.
pub const FEW_INSTALLS: u64 = 1000;

/// VS Code installs from Microsoft's marketplace; Cursor, Windsurf and VSCodium from Open VSX.
pub fn source(editor: &str) -> &'static str {
    if editor.starts_with("VS Code") { "vscode" } else { "openvsx" }
}

/// The marketplace's name, for the user.
pub fn label(source: &str) -> &'static str {
    if source == "vscode" { "VS Code Marketplace" } else { "Open VSX" }
}

/// Key of a listing in the state: `source|id`.
pub fn key(editor: &str, id: &str) -> String {
    format!("{}|{id}", source(editor))
}

/// Looks up `(source, id)` pairs. Returns the listings by key, and how many lookups failed.
pub async fn lookup(c: &Client, wanted: Vec<(String, String)>) -> (HashMap<String, Listing>, usize) {
    let mut out = HashMap::new();
    let mut failed = 0;
    let vscode: Vec<String> = wanted.iter().filter(|(s, _)| s == "vscode").map(|(_, id)| id.clone()).collect();
    for chunk in vscode.chunks(BATCH) {
        match query_vscode(c, chunk).await {
            Ok(found) => out.extend(found.into_iter().map(|(id, l)| (format!("vscode|{id}"), l))),
            Err(_) => failed += chunk.len(),
        }
    }
    let open: Vec<String> = wanted.into_iter().filter(|(s, _)| s == "openvsx").map(|(_, id)| id).collect();
    let results: Vec<(String, Res<Listing>)> = futures::stream::iter(open)
        .map(|id| async move {
            let r = query_open_vsx(c, &id).await;
            (id, r)
        })
        .buffer_unordered(4)
        .collect()
        .await;
    for (id, r) in results {
        match r {
            Ok(l) => {
                out.insert(format!("openvsx|{id}"), l);
            }
            Err(_) => failed += 1,
        }
    }
    (out, failed)
}

async fn query_vscode(c: &Client, ids: &[String]) -> Res<HashMap<String, Listing>> {
    let criteria: Vec<Value> = ids.iter().map(|id| json!({ "filterType": 7, "value": id })).collect();
    let body = json!({ "filters": [{ "criteria": criteria, "pageNumber": 1, "pageSize": ids.len() }], "flags": FLAGS });
    let req = c.post(VSCODE).header("Accept", "application/json;api-version=7.2-preview.1").json(&body);
    Ok(parse_vscode(&get_json(req).await?, ids, now()))
}

/// Every asked id gets a listing; ids missing from the answer are not listed.
pub fn parse_vscode(v: &Value, asked: &[String], at: i64) -> HashMap<String, Listing> {
    let mut out: HashMap<String, Listing> = asked.iter().map(|id| (id.to_lowercase(), Listing { checked: at, ..Default::default() })).collect();
    for e in v["results"][0]["extensions"].as_array().into_iter().flatten() {
        let id = format!("{}.{}", e["publisher"]["publisherName"].as_str().unwrap_or_default(), e["extensionName"].as_str().unwrap_or_default()).to_lowercase();
        let verified =
            e["publisher"]["flags"].as_str().is_some_and(|f| f.split(',').any(|x| x.trim() == "verified")) || e["publisher"]["isDomainVerified"] == true;
        let installs =
            e["statistics"].as_array().into_iter().flatten().find(|s| s["statisticName"] == "install").and_then(|s| s["value"].as_f64()).unwrap_or(0.0);
        out.insert(id, Listing { checked: at, found: true, verified, installs: installs as u64 });
    }
    out
}

async fn query_open_vsx(c: &Client, id: &str) -> Res<Listing> {
    let (namespace, name) = id.split_once('.').ok_or("not an extension id")?;
    let r = c.get(format!("{OPEN_VSX}/{namespace}/{name}")).send().await.map_err(explain)?;
    if r.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(Listing { checked: now(), ..Default::default() });
    }
    let v: Value = r.error_for_status().map_err(explain)?.json().await.map_err(explain)?;
    Ok(parse_open_vsx(&v, now()))
}

/// What Open VSX says about an extension.
pub fn parse_open_vsx(v: &Value, at: i64) -> Listing {
    if v["error"].is_string() {
        return Listing { checked: at, ..Default::default() };
    }
    Listing { checked: at, found: true, verified: v["verified"] == true, installs: v["downloadCount"].as_u64().unwrap_or(0) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_vscode_marketplace() {
        let v = json!({ "results": [{ "extensions": [
            { "publisher": { "publisherName": "esbenp", "flags": "verified" }, "extensionName": "prettier-vscode", "statistics": [{ "statisticName": "install", "value": 73604876.0 }] },
            { "publisher": { "publisherName": "Nobody", "flags": "none" }, "extensionName": "Tool", "statistics": [] }
        ]}]});
        let asked = ["esbenp.prettier-vscode".to_string(), "nobody.tool".into(), "gone.away".into()];
        let got = parse_vscode(&v, &asked, 5);
        assert_eq!(got["esbenp.prettier-vscode"], Listing { checked: 5, found: true, verified: true, installs: 73604876 });
        assert_eq!(got["nobody.tool"], Listing { checked: 5, found: true, verified: false, installs: 0 });
        assert_eq!(got["gone.away"], Listing { checked: 5, found: false, verified: false, installs: 0 });
    }

    #[test]
    fn reads_open_vsx() {
        assert_eq!(parse_open_vsx(&json!({ "verified": true, "downloadCount": 10 }), 1), Listing { checked: 1, found: true, verified: true, installs: 10 });
        assert!(!parse_open_vsx(&json!({ "error": "Extension not found: a.b" }), 1).found);
        assert_eq!((source("VS Code Insiders"), source("Cursor"), key("Cursor", "a.b")), ("vscode", "openvsx", "openvsx|a.b".into()));
    }

    #[tokio::test]
    #[ignore = "needs network access"]
    async fn live_looks_up_extensions() {
        let wanted = [
            ("vscode", "esbenp.prettier-vscode"),
            ("vscode", "nobody.does-not-exist-xyz"),
            ("openvsx", "esbenp.prettier-vscode"),
            ("openvsx", "nobody.does-not-exist-xyz"),
        ];
        let (got, failed) = lookup(&crate::shared::http::client(), wanted.iter().map(|(s, i)| (s.to_string(), i.to_string())).collect()).await;
        assert_eq!(failed, 0);
        assert!(got["vscode|esbenp.prettier-vscode"].found && got["vscode|esbenp.prettier-vscode"].installs > 1_000_000);
        assert!(!got["vscode|nobody.does-not-exist-xyz"].found);
        assert!(got["openvsx|esbenp.prettier-vscode"].found);
        assert!(!got["openvsx|nobody.does-not-exist-xyz"].found);
    }
}
