//! Clients for the public vulnerability databases. None of them needs an account.
use crate::lockfiles::py_name;
use crate::model::*;
use crate::version;
use futures::{StreamExt, stream};
use reqwest::Client;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::time::Duration;

const OSV: &str = "https://api.osv.dev/v1";
const KEV: &str = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
const EPSS: &str = "https://api.first.org/data/v1/epss";
const GITHUB: &str = "https://api.github.com/advisories";

/// OSV's name for the ecosystem of GitHub Actions.
pub const ACTIONS: &str = "GitHub Actions";

pub type Res<T> = Result<T, String>;

pub fn client() -> Client {
    Client::builder()
        .user_agent(concat!("SituationBoard/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(45))
        .connect_timeout(Duration::from_secs(10))
        .build()
        .expect("HTTP client")
}

pub fn explain(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "timed out".into()
    } else if e.is_connect() {
        "could not connect".into()
    } else if let Some(s) = e.status() {
        format!("answered with status {}", s.as_u16())
    } else {
        "sent an unreadable response".into()
    }
}

pub async fn get_json(req: reqwest::RequestBuilder) -> Res<Value> {
    req.send().await.and_then(|r| r.error_for_status()).map_err(explain)?.json().await.map_err(explain)
}

/// Retries once, because a run can involve hundreds of small requests.
async fn get_json_retry(c: &Client, url: &str) -> Res<Value> {
    match get_json(c.get(url)).await {
        Ok(v) => Ok(v),
        Err(_) => {
            tokio::time::sleep(Duration::from_millis(800)).await;
            get_json(c.get(url)).await
        }
    }
}

/// Advisory ids with their modification date, per `pkg_key`.
pub type Matches = HashMap<String, Vec<(String, String)>>;

/// Asks OSV which advisories apply to the given (ecosystem, name, version) triples.
pub async fn osv_match(c: &Client, packages: &[(String, String, String)]) -> Res<Matches> {
    let mut out = Matches::new();
    // (package, page token); OSV pages results for packages with many advisories.
    let mut todo: Vec<(&(String, String, String), Option<String>)> = packages.iter().map(|p| (p, None)).collect();
    while !todo.is_empty() {
        let rest = todo.split_off(todo.len().min(1000));
        let queries: Vec<Value> = todo
            .iter()
            .map(|((eco, name, ver), token)| {
                // OSV can't compare versions of actions, so ask for everything and compare here.
                let mut q = if eco == ACTIONS {
                    json!({"package": {"ecosystem": eco, "name": name}})
                } else {
                    json!({"package": {"ecosystem": eco, "name": name}, "version": ver})
                };
                if let Some(t) = token {
                    q["page_token"] = json!(t);
                }
                q
            })
            .collect();
        let v = get_json(c.post(format!("{OSV}/querybatch")).json(&json!({ "queries": queries }))).await?;
        let results = v["results"].as_array().filter(|r| r.len() == todo.len()).ok_or("sent an incomplete response")?;
        let mut next = vec![];
        for ((pkg, _), r) in todo.iter().zip(results) {
            let entry = out.entry(pkg_key(&pkg.0, &pkg.1, &pkg.2)).or_default();
            for m in r["vulns"].as_array().into_iter().flatten() {
                entry.push((text(&m["id"]), text(&m["modified"])));
            }
            if let Some(t) = r["next_page_token"].as_str() {
                next.push((*pkg, Some(t.to_string())));
            }
        }
        todo = next;
        todo.extend(rest);
    }
    Ok(out)
}

/// Loads advisory details. Returns what worked plus the number that failed.
pub async fn osv_details(c: &Client, ids: Vec<String>) -> (Vec<Vuln>, usize) {
    let results: Vec<Res<Value>> = stream::iter(ids)
        .map(|id| async move { get_json_retry(c, &format!("{OSV}/vulns/{id}")).await })
        .buffer_unordered(16)
        .collect()
        .await;
    let total = results.len();
    let ok: Vec<Vuln> = results.into_iter().flatten().map(|v| parse_vuln(&v)).collect();
    let failed = total - ok.len();
    (ok, failed)
}

fn text(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_string()
}

fn first_line(s: &str) -> String {
    let line = s.lines().map(|l| l.trim_start_matches('#').trim()).find(|l| !l.is_empty()).unwrap_or_default();
    line.chars().take(200).collect()
}

pub fn normal_name(ecosystem: &str, name: &str) -> String {
    match ecosystem {
        "PyPI" => py_name(name),
        "Packagist" | "NuGet" => name.to_lowercase(),
        _ => name.into(),
    }
}

pub fn parse_vuln(v: &Value) -> Vuln {
    let id = text(&v["id"]);
    let aliases: Vec<String> = v["aliases"].as_array().into_iter().flatten().map(text).collect();
    let db = &v["database_specific"];
    let score = v["severity"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|s| cvss3(s["score"].as_str()?))
        .fold(None, |m: Option<f32>, s| Some(m.map_or(s, |m| m.max(s))));
    let severity = match db["severity"].as_str().map(str::to_lowercase).as_deref() {
        Some("critical") => "critical",
        Some("high") => "high",
        Some("moderate" | "medium") => "moderate",
        Some("low") => "low",
        _ => match score {
            Some(s) if s >= 9.0 => "critical",
            Some(s) if s >= 7.0 => "high",
            Some(s) if s >= 4.0 => "moderate",
            Some(s) if s > 0.0 => "low",
            _ => "unknown",
        },
    };
    let malware = std::iter::once(&id).chain(&aliases).any(|i| i.starts_with("MAL-"))
        || db["cwe_ids"].as_array().is_some_and(|c| c.iter().any(|c| c == "CWE-506"));
    let affected = v["affected"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|a| {
            let ecosystem = text(&a["package"]["ecosystem"]).split(':').next().unwrap_or_default().to_string();
            let (mut ranges, mut closed) = (vec![], vec![]);
            for r in a["ranges"].as_array().into_iter().flatten().filter(|r| r["type"] != "GIT") {
                let mut from = None;
                for e in r["events"].as_array().into_iter().flatten() {
                    if let Some(i) = e["introduced"].as_str() {
                        if let Some(open) = from.replace(i.to_string()) {
                            ranges.push((open, None));
                        }
                    } else if let Some(f) = e["fixed"].as_str() {
                        ranges.push((from.take().unwrap_or_else(|| "0".into()), Some(f.to_string())));
                    } else if let Some(l) = e["last_affected"].as_str() {
                        closed.push((from.clone().unwrap_or_else(|| "0".into()), l.to_string()));
                    }
                }
                if let Some(open) = from {
                    ranges.push((open, None));
                }
            }
            Affected {
                name: normal_name(&ecosystem, a["package"]["name"].as_str().unwrap_or_default()),
                informational: a["database_specific"]["informational"].is_string(),
                symbols: symbols(&a["ecosystem_specific"]),
                ecosystem,
                ranges,
                closed,
            }
        })
        .collect();
    let summary = v["summary"].as_str().filter(|s| !s.is_empty()).map(str::to_string);
    Vuln {
        summary: summary.unwrap_or_else(|| first_line(v["details"].as_str().unwrap_or("No description published"))),
        modified: text(&v["modified"]),
        published: text(&v["published"]),
        severity: severity.into(),
        id,
        aliases,
        score,
        malware,
        affected,
        parsed: PARSER,
    }
}

/// Raise when `parse_vuln` reads more, so stored advisories are loaded again.
pub const PARSER: u8 = 1;

/// Affected functions: Go lists them per import path, RustSec as paths, others sometimes as names.
fn symbols(e: &Value) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = vec![];
    for imp in e["imports"].as_array().into_iter().flatten() {
        let path = text(&imp["path"]);
        out.extend(imp["symbols"].as_array().into_iter().flatten().filter_map(Value::as_str).map(|s| (path.clone(), s.to_string())));
    }
    let named = e["affects"]["functions"].as_array().into_iter().chain(e["affected_functions"].as_array()).flatten();
    out.extend(named.filter_map(Value::as_str).map(|s| (String::new(), s.to_string())));
    out
}

impl Vuln {
    pub fn entry(&self, ecosystem: &str, name: &str) -> Vec<&Affected> {
        let name = normal_name(ecosystem, name);
        self.affected.iter().filter(|a| a.ecosystem == ecosystem && a.name == name).collect()
    }

    /// The first release after `installed` that closes the range it falls into.
    pub fn fix_for(&self, ecosystem: &str, name: &str, installed: &str) -> Option<String> {
        let installed = &version::concrete(ecosystem, installed);
        self.entry(ecosystem, name)
            .iter()
            .flat_map(|a| &a.ranges)
            .filter(|(from, _)| version::compare(from, installed).is_le())
            .filter_map(|(_, fixed)| fixed.clone())
            .filter(|f| version::compare(f, installed).is_gt())
            .min_by(|a, b| version::compare(a, b))
    }

    /// Whether `installed` falls into an affected range.
    pub fn affects(&self, ecosystem: &str, name: &str, installed: &str) -> bool {
        let v = version::concrete(ecosystem, installed);
        self.entry(ecosystem, name).iter().any(|a| {
            a.ranges.iter().any(|(from, fixed)| {
                version::compare(from, &v).is_le()
                    && match fixed {
                        Some(f) => version::compare(&v, f).is_lt(),
                        None => !a.closed.iter().any(|(f, last)| f == from && version::compare(&v, last).is_gt()),
                    }
            })
        })
    }

    pub fn cve(&self) -> Option<&str> {
        std::iter::once(&self.id).chain(&self.aliases).find(|i| i.starts_with("CVE-")).map(String::as_str)
    }
}

/// CVSS v3.x base score. v4 vectors return None; their advisories carry a severity label instead.
pub fn cvss3(vector: &str) -> Option<f32> {
    let body = vector.strip_prefix("CVSS:3.1/").or_else(|| vector.strip_prefix("CVSS:3.0/"))?;
    let m: HashMap<&str, &str> = body.split('/').filter_map(|p| p.split_once(':')).collect();
    let changed = *m.get("S")? == "C";
    let av = match *m.get("AV")? { "N" => 0.85, "A" => 0.62, "L" => 0.55, _ => 0.2 };
    let ac = if *m.get("AC")? == "L" { 0.77 } else { 0.44 };
    let pr = match (*m.get("PR")?, changed) {
        ("N", _) => 0.85,
        ("L", false) => 0.62,
        ("L", true) => 0.68,
        (_, false) => 0.27,
        (_, true) => 0.5,
    };
    let ui = if *m.get("UI")? == "N" { 0.85 } else { 0.62 };
    let cia = |k| m.get(k).map(|v| match *v { "H" => 0.56, "L" => 0.22, _ => 0.0 });
    let iss: f64 = 1.0 - (1.0 - cia("C")?) * (1.0 - cia("I")?) * (1.0 - cia("A")?);
    let impact = if changed { 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02f64).powi(15) } else { 6.42 * iss };
    if impact <= 0.0 {
        return Some(0.0);
    }
    let base = (impact + 8.22 * av * ac * pr * ui) * if changed { 1.08 } else { 1.0 };
    Some(((base.min(10.0) * 10.0 - 1e-6).ceil() / 10.0) as f32)
}

/// CISA's catalog of vulnerabilities that are being exploited.
pub async fn kev(c: &Client) -> Res<HashMap<String, Kev>> {
    let v = get_json(c.get(KEV)).await?;
    let list = v["vulnerabilities"].as_array().ok_or("sent an unreadable response")?;
    Ok(list
        .iter()
        .map(|k| {
            (text(&k["cveID"]), Kev {
                name: text(&k["vulnerabilityName"]),
                description: text(&k["shortDescription"]),
                added: text(&k["dateAdded"]),
                ransomware: k["knownRansomwareCampaignUse"] == "Known",
            })
        })
        .collect())
}

/// Estimated probability (0 to 1) that a CVE is exploited within the next 30 days.
pub async fn epss(c: &Client, cves: &[String]) -> Res<HashMap<String, f32>> {
    let mut out = HashMap::new();
    for chunk in cves.chunks(80) {
        let v = get_json_retry(c, &format!("{EPSS}?limit=100&cve={}", chunk.join(","))).await?;
        for d in v["data"].as_array().into_iter().flatten() {
            if let Some(p) = d["epss"].as_str().and_then(|s| s.parse().ok()) {
                out.insert(text(&d["cve"]), p);
            }
        }
    }
    Ok(out)
}

/// The newest entries of GitHub's advisory database. `kind` is `reviewed` or `malware`.
pub async fn advisories(c: &Client, kind: &str) -> Res<Vec<Advisory>> {
    let url = format!("{GITHUB}?type={kind}&sort=published&direction=desc&per_page=100");
    let v = get_json(c.get(url).header("Accept", "application/vnd.github+json")).await?;
    Ok(v.as_array()
        .ok_or("sent an unreadable response")?
        .iter()
        .filter(|a| a["withdrawn_at"].is_null())
        .map(|a| {
            let mut seen = HashSet::new();
            let packages = a["vulnerabilities"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|p| {
                    let ecosystem = match p["package"]["ecosystem"].as_str()? {
                        "pip" => "PyPI",
                        "rust" => "crates.io",
                        "go" => "Go",
                        "rubygems" => "RubyGems",
                        "composer" => "Packagist",
                        "maven" => "Maven",
                        "nuget" => "NuGet",
                        other => other,
                    };
                    let range = text(&p["vulnerable_version_range"]);
                    let name = normal_name(ecosystem, p["package"]["name"].as_str()?);
                    seen.insert((name.clone(), range.clone())).then(|| AdvisoryPackage {
                        ecosystem: ecosystem.into(),
                        name,
                        range,
                        fixed: p["first_patched_version"].as_str().map(str::to_string),
                    })
                })
                .collect();
            Advisory {
                id: text(&a["ghsa_id"]),
                cve: a["cve_id"].as_str().map(str::to_string),
                summary: text(&a["summary"]),
                description: String::new(),
                severity: match a["severity"].as_str() {
                    Some("medium") => "moderate".into(),
                    s => s.unwrap_or("unknown").into(),
                },
                kind: kind.into(),
                published: text(&a["published_at"]),
                url: text(&a["html_url"]),
                packages,
            }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scores_cvss() {
        assert_eq!(cvss3("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H"), Some(10.0));
        assert_eq!(cvss3("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"), Some(9.8));
        assert_eq!(cvss3("CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H"), Some(7.2));
        assert_eq!(cvss3("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N"), Some(6.1));
        assert_eq!(cvss3("CVSS:4.0/AV:N"), None);
    }

    #[test]
    fn picks_the_fix_for_the_installed_branch() {
        let v = parse_vuln(&json!({"id": "GHSA-x", "aliases": ["CVE-1"], "affected": [{
            "package": {"ecosystem": "npm", "name": "a"},
            "ranges": [{"type": "SEMVER", "events": [{"introduced": "0"}, {"fixed": "1.4.0"}, {"introduced": "2.0.0"}, {"fixed": "2.1.0"}]}]
        }]}));
        assert_eq!(v.fix_for("npm", "a", "1.0.0").as_deref(), Some("1.4.0"));
        assert_eq!(v.fix_for("npm", "a", "2.0.5").as_deref(), Some("2.1.0"));
        assert_eq!(v.fix_for("npm", "b", "2.0.5"), None);
        assert_eq!(v.cve(), Some("CVE-1"));
        assert_eq!(v.parsed, PARSER);
    }

    #[test]
    fn reads_affected_functions() {
        let v = parse_vuln(&json!({"id": "x", "affected": [
            {"package": {"ecosystem": "Go", "name": "golang.org/x/net"}, "ecosystem_specific": {"imports": [{"path": "golang.org/x/net/http2", "symbols": ["Server.ServeConn"]}]}},
            {"package": {"ecosystem": "crates.io", "name": "smallvec"}, "ecosystem_specific": {"affects": {"functions": ["smallvec::SmallVec::insert_many"]}, "affected_functions": null}},
            {"package": {"ecosystem": "npm", "name": "a"}}
        ]}));
        let s = |i: usize| v.affected[i].symbols.clone();
        assert_eq!(s(0), [("golang.org/x/net/http2".to_string(), "Server.ServeConn".to_string())]);
        assert_eq!(s(1), [(String::new(), "smallvec::SmallVec::insert_many".to_string())]);
        assert!(s(2).is_empty());
    }
}
