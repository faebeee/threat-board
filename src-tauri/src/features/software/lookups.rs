//! Which vulnerabilities affect the version of a tracked product: OSV for open-source products, and, when the user
//! allowed it, the National Vulnerability Database by the product's CPE name. Only the product's name and version
//! are sent.
use super::catalog::{self, Entry};
use crate::features::packages;
use crate::shared::http::{Res, get_json};
use crate::shared::model::*;
use crate::shared::version;
use reqwest::Client;
use serde_json::Value;
use std::collections::HashSet;
use std::time::Duration;

const NVD: &str = "https://services.nvd.nist.gov/rest/json/cves/2.0";
/// A product is looked up again after this long, or at once when its version changes.
const RECHECK: i64 = 86_400;
/// NVD allows five requests in 30 seconds without an API key.
const NVD_PAUSE: Duration = Duration::from_millis(6_500);

/// The version of a tracked product: the one the user set, else the one found on this computer.
pub fn version_of(s: &State, p: &Product) -> String {
    if !p.version.trim().is_empty() {
        return p.version.trim().to_string();
    }
    s.found.iter().find(|f| f.id == p.id).map(|f| f.version.clone()).unwrap_or_default()
}

/// The key a lookup is kept under. Projects that use the same version of a product share it.
pub fn check_key(id: &str, version: &str) -> String {
    format!("{id}@{version}")
}

/// The last lookup of a tracked product at the version it has now.
pub fn check_of<'a>(s: &'a State, p: &Product) -> Option<&'a ProductCheck> {
    s.product_checks.get(&check_key(&p.id, &version_of(s, p)))
}

/// A product due for a lookup: its id and version, and where it can be looked up.
#[derive(Debug, Clone, PartialEq)]
pub struct Job {
    pub id: String,
    pub version: String,
    pub osv: Option<(&'static str, &'static str)>,
    /// (part, vendor, product) of its CPE name, when NVD may be asked.
    pub cpe: Option<(&'static str, &'static str, &'static str)>,
}

/// Products with a known version that a database covers, and that were not looked up today at this version.
/// Results of products and versions no longer tracked are dropped.
pub fn due(s: &mut State, at: i64) -> Vec<Job> {
    let tracked: HashSet<String> = s.products.iter().map(|p| check_key(&p.id, &version_of(s, p))).collect();
    s.product_checks.retain(|key, _| tracked.contains(key));
    let mut asked = HashSet::new();
    s.products
        .iter()
        .filter_map(|p| {
            let e = catalog::get(&p.id)?;
            let version = version_of(s, p);
            let cpe = cpe(e).filter(|_| s.settings.nvd);
            if version.is_empty() || (e.osv.is_none() && cpe.is_none()) {
                return None;
            }
            let key = check_key(&p.id, &version);
            let fresh = s.product_checks.get(&key).is_some_and(|c| at - c.checked < RECHECK && c.error.is_none());
            (!fresh && asked.insert(key)).then(|| Job { id: p.id.clone(), version, osv: e.osv, cpe })
        })
        .collect()
}

/// (part, vendor, product) of an entry's CPE name: operating systems are part `o`, everything else `a`.
fn cpe(e: &Entry) -> Option<(&'static str, &'static str, &'static str)> {
    let (vendor, product) = e.cpe?.split_once(':')?;
    Some((if matches!(e.id, "macos" | "windows") { "o" } else { "a" }, vendor, product))
}

/// Looks the products up, one after the other so NVD's rate limit holds.
pub async fn lookup(c: &Client, jobs: Vec<Job>, at: i64) -> Vec<(String, ProductCheck)> {
    let mut out = vec![];
    let mut asked_nvd = false;
    for job in jobs {
        let mut vulns = vec![];
        let mut errors = vec![];
        if let Some((eco, name)) = job.osv {
            match osv(c, eco, name, &job.version).await {
                Ok(v) => vulns.extend(v),
                Err(e) => errors.push(format!("OSV {e}")),
            }
        }
        if let Some(cpe) = job.cpe {
            if asked_nvd {
                tokio::time::sleep(NVD_PAUSE).await;
            }
            asked_nvd = true;
            let url = format!("{NVD}?virtualMatchString=cpe:2.3:{}:{}:{}:{}&resultsPerPage=2000", cpe.0, cpe.1, cpe.2, job.version);
            match get_json(c.get(url)).await {
                Ok(v) => {
                    for found in nvd_vulns(&v, cpe, &job.version) {
                        if !vulns.iter().any(|x: &ProductVuln| x.cve.is_some() && x.cve == found.cve) {
                            vulns.push(found);
                        }
                    }
                }
                Err(e) => errors.push(format!("The National Vulnerability Database {e}")),
            }
        }
        vulns.sort_by(|a, b| crate::shared::findings::rank(&a.severity).cmp(&crate::shared::findings::rank(&b.severity)).then(b.published.cmp(&a.published)));
        let error = (!errors.is_empty()).then(|| errors.join("; "));
        out.push((job.id, ProductCheck { checked: at, version: job.version, vulns, error }));
    }
    out
}

/// The advisories OSV has for one version of an open-source product.
async fn osv(c: &Client, eco: &str, name: &str, version: &str) -> Res<Vec<ProductVuln>> {
    let matches = packages::osv_match(c, &[(eco.into(), name.into(), version.into())]).await?;
    let ids: Vec<String> = matches.into_values().flatten().map(|(id, _)| id).collect();
    let (vulns, _) = packages::osv_details(c, ids).await;
    Ok(vulns.iter().filter(|v| !v.malware).map(|v| from_osv(v, name, version)).collect())
}

/// An OSV record as a product vulnerability, with the first version that fixes the installed one.
pub fn from_osv(v: &Vuln, name: &str, version: &str) -> ProductVuln {
    let fixed = v
        .affected
        .iter()
        .filter(|a| a.name == name)
        .flat_map(|a| &a.ranges)
        .filter(|(from, _)| from.is_empty() || from == "0" || version::compare(version, from).is_ge())
        .filter_map(|(_, fix)| fix.clone())
        .find(|fix| version::compare(version, fix).is_lt());
    ProductVuln {
        id: v.id.clone(),
        cve: v.aliases.iter().chain(std::iter::once(&v.id)).find(|a| a.starts_with("CVE-")).cloned(),
        summary: v.summary.clone(),
        severity: v.severity.clone(),
        score: v.score,
        fixed: fixed.map(|f| f.trim_start_matches('v').to_string()),
        published: v.published.chars().take(10).collect(),
        url: format!("https://osv.dev/vulnerability/{}", v.id),
        source: "osv".into(),
    }
}

/// The CVEs of an NVD answer that affect this version. NVD also answers with CVEs of other exact versions of the
/// product, so every CPE match is checked here: its own version, or its range.
pub fn nvd_vulns(v: &Value, (part, vendor, product): (&str, &str, &str), version: &str) -> Vec<ProductVuln> {
    let prefix = format!("cpe:2.3:{part}:{vendor}:{product}:");
    let text = |v: &Value| v.as_str().unwrap_or_default().to_string();
    v["vulnerabilities"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let cve = &item["cve"];
            let mut fixed: Option<String> = None;
            let mut hit = false;
            for m in cve["configurations"]
                .as_array()
                .into_iter()
                .flatten()
                .flat_map(|c| c["nodes"].as_array().into_iter().flatten())
                .flat_map(|n| n["cpeMatch"].as_array().into_iter().flatten())
            {
                let criteria = text(&m["criteria"]);
                if m["vulnerable"] != true || !criteria.starts_with(&prefix) {
                    continue;
                }
                let exact = criteria[prefix.len()..].split(':').next().unwrap_or("*");
                let ok = if exact == "*" || exact == "-" {
                    let bound = |key: &str, test: fn(std::cmp::Ordering) -> bool| m[key].as_str().is_none_or(|b| test(version::compare(version, b)));
                    bound("versionStartIncluding", |o| o.is_ge())
                        && bound("versionStartExcluding", |o| o.is_gt())
                        && bound("versionEndIncluding", |o| o.is_le())
                        && bound("versionEndExcluding", |o| o.is_lt())
                        && ["versionStartIncluding", "versionStartExcluding", "versionEndIncluding", "versionEndExcluding"].iter().any(|k| m[k].is_string())
                } else {
                    version::compare(version, exact).is_eq()
                };
                if ok {
                    hit = true;
                    if let Some(end) = m["versionEndExcluding"].as_str() {
                        fixed = Some(end.to_string());
                    }
                }
            }
            if !hit {
                return None;
            }
            let id = text(&cve["id"]);
            let metric =
                ["cvssMetricV40", "cvssMetricV31", "cvssMetricV30", "cvssMetricV2"].iter().find_map(|k| cve["metrics"][k].as_array().and_then(|a| a.first()));
            let score = metric.and_then(|m| m["cvssData"]["baseScore"].as_f64()).map(|s| s as f32);
            let severity =
                metric.map(|m| m["cvssData"]["baseSeverity"].as_str().or(m["baseSeverity"].as_str()).unwrap_or_default().to_lowercase()).unwrap_or_default();
            let summary = cve["descriptions"].as_array().into_iter().flatten().find(|d| d["lang"] == "en").map(|d| text(&d["value"])).unwrap_or_default();
            Some(ProductVuln {
                cve: Some(id.clone()),
                url: format!("https://nvd.nist.gov/vuln/detail/{id}"),
                id,
                summary: summary.chars().take(400).collect(),
                severity: match severity.as_str() {
                    "medium" => "moderate".into(),
                    "critical" | "high" | "low" => severity,
                    _ => "unknown".into(),
                },
                score,
                fixed,
                published: text(&cve["published"]).chars().take(10).collect(),
                source: "nvd".into(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tracked(id: &str, version: &str) -> Product {
        Product { id: id.into(), name: id.into(), version: version.into(), ..Default::default() }
    }

    #[test]
    fn looks_up_products_with_a_known_version_once_a_day() {
        let mut s = State { products: vec![tracked("kubernetes", "1.30.2"), tracked("1password", "8.10.30"), tracked("okta", "")], ..Default::default() };
        s.found.push(FoundProduct { id: "okta".into(), version: "1.0".into(), place: "okta".into() });
        // Kubernetes is open source; 1Password only NVD knows, which is off by default; Okta is in no database.
        let jobs = due(&mut s, 1000);
        assert_eq!(jobs.iter().map(|j| (j.id.as_str(), j.version.as_str())).collect::<Vec<_>>(), [("kubernetes", "1.30.2")]);
        s.settings.nvd = true;
        assert_eq!(due(&mut s, 1000).len(), 2);
        s.product_checks.insert("kubernetes@1.30.2".into(), ProductCheck { checked: 1000, version: "1.30.2".into(), ..Default::default() });
        s.product_checks.insert("gone".into(), ProductCheck::default());
        let ids: Vec<_> = due(&mut s, 2000).into_iter().map(|j| j.id).collect();
        assert_eq!(ids, ["1password"]);
        assert!(!s.product_checks.contains_key("gone"));
        s.products[0].version = "1.30.3".into();
        assert!(due(&mut s, 2000).iter().any(|j| j.id == "kubernetes"));
    }

    #[test]
    fn uses_the_version_found_on_this_computer_unless_one_is_set() {
        let mut s = State { products: vec![tracked("docker", "")], ..Default::default() };
        assert_eq!(version_of(&s, &s.products[0]), "");
        s.found.push(FoundProduct { id: "docker".into(), version: "27.1.1".into(), place: "docker".into() });
        assert_eq!(version_of(&s, &s.products[0]), "27.1.1");
        s.products[0].version = " 26.0 ".into();
        assert_eq!(version_of(&s, &s.products[0]), "26.0");
    }

    #[test]
    fn keeps_only_the_cves_that_affect_this_version() {
        let cve = |id: &str, matches: Value| {
            json!({"cve": {"id": id, "published": "2026-03-01T10:00:00.000", "descriptions": [{"lang": "en", "value": "A flaw."}],
            "metrics": {"cvssMetricV31": [{"cvssData": {"baseScore": 8.1, "baseSeverity": "HIGH"}}]},
            "configurations": [{"nodes": [{"cpeMatch": matches}]}]}})
        };
        let answer = json!({"vulnerabilities": [
            cve("CVE-2026-1", json!([{"vulnerable": true, "criteria": "cpe:2.3:a:1password:1password:*:*:*:*:*:*:*:*", "versionStartIncluding": "8.0", "versionEndExcluding": "8.10.36"}])),
            cve("CVE-2012-6369", json!([{"vulnerable": true, "criteria": "cpe:2.3:a:1password:1password:3.9.9:*:*:*:*:*:*:*"}])),
            cve("CVE-2026-2", json!([{"vulnerable": true, "criteria": "cpe:2.3:a:1password:1password:8.10.30:*:*:*:*:*:*:*"}])),
            cve("CVE-2026-3", json!([{"vulnerable": false, "criteria": "cpe:2.3:a:1password:1password:*:*:*:*:*:*:*:*", "versionEndExcluding": "9.0"}])),
        ]});
        let found = nvd_vulns(&answer, ("a", "1password", "1password"), "8.10.30");
        let got: Vec<_> = found.iter().map(|v| (v.id.as_str(), v.fixed.as_deref(), v.severity.as_str())).collect();
        assert_eq!(got, [("CVE-2026-1", Some("8.10.36"), "high"), ("CVE-2026-2", None, "high")]);
        assert_eq!(found[0].published, "2026-03-01");
        assert_eq!(found[0].url, "https://nvd.nist.gov/vuln/detail/CVE-2026-1");
    }

    #[test]
    fn reads_the_fix_from_an_osv_record() {
        let v = Vuln {
            id: "GHSA-x".into(),
            aliases: vec!["CVE-2026-9".into()],
            severity: "critical".into(),
            published: "2026-02-03T00:00:00Z".into(),
            affected: vec![Affected {
                ecosystem: "Go".into(),
                name: "k8s.io/kubernetes".into(),
                ranges: vec![("0".into(), Some("1.29.9".into())), ("1.30.0".into(), Some("1.30.5".into()))],
                ..Default::default()
            }],
            ..Default::default()
        };
        let p = from_osv(&v, "k8s.io/kubernetes", "1.30.2");
        assert_eq!((p.cve.as_deref(), p.fixed.as_deref(), p.published.as_str()), (Some("CVE-2026-9"), Some("1.30.5"), "2026-02-03"));
    }
}
