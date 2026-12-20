//! Documents for others: a CycloneDX SBOM of a project with its vulnerabilities and their analysis,
//! and an OpenVEX file with the decision on each finding. Both are written only to the file the user picks.
use super::ranking::{self, Finding, PackageRow};
use crate::shared::model::*;
use crate::shared::naming::ACTIONS;
use crate::shared::naming::py_name;
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// Package URL (purl) of an installed version.
pub fn purl(ecosystem: &str, name: &str, version: &str) -> Option<String> {
    let path = match ecosystem {
        "npm" => format!("npm/{}", name.replacen('@', "%40", 1)),
        "PyPI" => format!("pypi/{}", py_name(name)),
        "crates.io" => format!("cargo/{name}"),
        "Go" => format!("golang/{name}"),
        "RubyGems" => format!("gem/{name}"),
        "Packagist" => format!("composer/{name}"),
        "Maven" => format!("maven/{}", name.replacen(':', "/", 1)),
        "NuGet" => format!("nuget/{name}"),
        ACTIONS => format!("github/{name}"),
        _ => return None,
    };
    Some(format!("pkg:{path}@{version}"))
}

fn rfc3339(at: i64) -> String {
    chrono::DateTime::from_timestamp(at, 0).unwrap_or_default().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

/// Random enough for a document id, without a dependency for it.
fn uuid(seed: &str) -> String {
    let hash = |salt: u64| seed.bytes().fold(0xcbf29ce484222325u64 ^ salt, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3));
    let nanos = chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default() as u64;
    let (a, b) = (hash(nanos), hash(nanos.rotate_left(17) ^ 0x9e3779b97f4a7c15));
    let x = format!("{a:016x}{b:016x}");
    format!("{}-{}-4{}-{}{}-{}", &x[..8], &x[8..12], &x[13..16], ["8", "9", "a", "b"][(b & 3) as usize], &x[17..20], &x[20..32])
}

fn rows_of<'a>(rows: &'a [PackageRow], folder: &str) -> impl Iterator<Item = &'a PackageRow> + 'a {
    let folder = folder.to_string();
    rows.iter().filter(move |r| r.folder_id == folder)
}

fn products(r: &PackageRow) -> Vec<String> {
    let mut out: Vec<String> = r.installs.iter().filter_map(|i| purl(&r.ecosystem, &r.name, &i.version)).collect();
    out.dedup();
    out
}

/// The OpenVEX statement for one finding: the user's decision, or "affected" with what to do.
fn vex_statement(r: &PackageRow, f: &Finding) -> Value {
    let mut st = json!({
        "vulnerability": { "name": f.cve.clone().unwrap_or_else(|| f.id.clone()), "aliases": [f.id] },
        "products": products(r).into_iter().map(|p| json!({ "@id": p })).collect::<Vec<_>>(),
    });
    let reason = f.dismissed.clone().unwrap_or_default();
    let (status, justification, action) = match f.status.as_deref().filter(|_| f.dismissed.is_some()) {
        Some("not_reachable") => ("not_affected", Some("vulnerable_code_not_in_execute_path"), None),
        Some("mitigated") => ("not_affected", Some("inline_mitigations_already_exist"), None),
        Some("wrong_match") => ("not_affected", Some("vulnerable_code_not_present"), None),
        Some("planned") => {
            let by = f.review.map(|t| format!(" by {}", &rfc3339(t)[..10])).unwrap_or_default();
            ("affected", None, Some(format!("Fix planned{by}: {reason}")))
        }
        Some("accepted") => ("affected", None, Some(format!("Risk accepted: {reason}"))),
        Some(_) => ("affected", None, Some(format!("Set aside: {reason}"))),
        None if f.malware => ("affected", None, Some("Remove this package: this version is malicious".into())),
        None => ("affected", None, Some(f.fix.as_ref().map_or("No fixed version has been published yet".into(), |v| format!("Update to {v} or later")))),
    };
    st["status"] = json!(status);
    if let Some(j) = justification {
        st["justification"] = json!(j);
        st["impact_statement"] = json!(reason);
    }
    if let Some(a) = action {
        st["action_statement"] = json!(a);
    }
    st
}

/// An OpenVEX document of a project: for each advisory whether it affects the project, with the user's reasons.
pub fn openvex(s: &State, folder: &Folder) -> Value {
    let rows = ranking::packages(s);
    let statements: Vec<Value> =
        rows_of(&rows, &folder.id).flat_map(|r| r.advisories.iter().filter(|f| !f.informational).map(move |f| vex_statement(r, f))).collect();
    let now = now();
    json!({
        "@context": "https://openvex.dev/ns/v0.2.0",
        "@id": format!("urn:uuid:{}", uuid(&folder.id)),
        "author": "Situation Board",
        "role": "Document creator",
        "timestamp": rfc3339(now),
        "version": 1,
        "tooling": format!("Situation Board {}", env!("CARGO_PKG_VERSION")),
        "statements": statements,
    })
}

/// CycloneDX analysis of one finding.
fn analysis(f: &Finding) -> Value {
    let reason = f.dismissed.clone().unwrap_or_default();
    let (state, justification, response): (&str, Option<&str>, Vec<&str>) = match f.status.as_deref().filter(|_| f.dismissed.is_some()) {
        Some("not_reachable") => ("not_affected", Some("code_not_reachable"), vec![]),
        Some("mitigated") => ("not_affected", Some("protected_by_mitigating_control"), vec![]),
        Some("wrong_match") => ("false_positive", None, vec![]),
        Some("accepted") => ("exploitable", None, vec!["will_not_fix"]),
        Some("planned") => ("exploitable", None, vec!["update"]),
        Some(_) => ("in_triage", None, vec![]),
        None => ("in_triage", None, if f.fix.is_some() { vec!["update"] } else { vec![] }),
    };
    let mut a = json!({ "state": state });
    if let Some(j) = justification {
        a["justification"] = json!(j);
    }
    if !response.is_empty() {
        a["response"] = json!(response);
    }
    if !reason.is_empty() {
        a["detail"] = json!(reason);
    }
    a
}

/// A CycloneDX SBOM of a project: every installed package with its vulnerabilities.
pub fn cyclonedx(s: &State, folder: &Folder) -> Value {
    let mut components: BTreeMap<String, Value> = BTreeMap::new();
    for p in &folder.scan.packages {
        let Some(id) = purl(&p.ecosystem, &p.name, &p.version) else {
            continue;
        };
        let scope = if p.dev { "optional" } else { "required" };
        let entry = components.entry(id.clone()).or_insert_with(|| {
            json!({ "type": if p.ecosystem == ACTIONS { "application" } else { "library" }, "bom-ref": id, "name": p.name, "version": p.version, "purl": id, "scope": scope })
        });
        // Required wins when a version is both a runtime and a dev dependency.
        if scope == "required" {
            entry["scope"] = json!("required");
        }
    }
    let rows = ranking::packages(s);
    let vulnerabilities: Vec<Value> = rows_of(&rows, &folder.id)
        .flat_map(|r| {
            r.advisories.iter().filter(|f| !f.informational).map(move |f| {
                let mut rating = json!({ "severity": if f.severity == "moderate" { "medium" } else { f.severity.as_str() } });
                if let Some(score) = f.score {
                    rating["score"] = json!(score);
                    rating["method"] = json!("CVSSv31");
                }
                json!({
                    "bom-ref": format!("{}|{}", f.id, r.name),
                    "id": f.cve.clone().unwrap_or_else(|| f.id.clone()),
                    "source": { "name": "OSV", "url": format!("https://osv.dev/vulnerability/{}", f.id) },
                    "description": f.summary,
                    "ratings": [rating],
                    "analysis": analysis(f),
                    "affects": products(r).into_iter().map(|p| json!({ "ref": p })).collect::<Vec<_>>(),
                })
            })
        })
        .collect();
    json!({
        "bomFormat": "CycloneDX",
        "specVersion": "1.5",
        "serialNumber": format!("urn:uuid:{}", uuid(&folder.id)),
        "version": 1,
        "metadata": {
            "timestamp": rfc3339(now()),
            "tools": { "components": [{ "type": "application", "name": "Situation Board", "version": env!("CARGO_PKG_VERSION") }] },
            "component": { "type": "application", "bom-ref": "project", "name": folder.name },
        },
        "components": components.into_values().collect::<Vec<_>>(),
        "vulnerabilities": vulnerabilities,
    })
}

/// Writes the chosen document for a monitored folder to `path`.
pub fn write(s: &State, folder_id: &str, format: &str, path: &str) -> Result<(), String> {
    let folder = s.folders.iter().find(|f| f.id == folder_id).ok_or("This project is no longer monitored")?;
    let doc = match format {
        "openvex" => openvex(s, folder),
        "cyclonedx" => cyclonedx(s, folder),
        _ => return Err(format!("Unknown format {format}")),
    };
    let text = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| format!("The file could not be written: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_package_urls() {
        assert_eq!(purl("npm", "@scope/pkg", "1.0.0").unwrap(), "pkg:npm/%40scope/pkg@1.0.0");
        assert_eq!(purl("PyPI", "Django_REST", "3.0").unwrap(), "pkg:pypi/django-rest@3.0");
        assert_eq!(purl("Maven", "org.apache:commons", "1.2").unwrap(), "pkg:maven/org.apache/commons@1.2");
        assert_eq!(purl("GitHub Actions", "actions/checkout", "4.1.0").unwrap(), "pkg:github/actions/checkout@4.1.0");
        assert!(purl("Hex", "x", "1").is_none());
        let id = uuid("f");
        assert_eq!((id.len(), &id[14..15]), (36, "4"));
    }

    fn state() -> State {
        let pkg = |name: &str, dev| Installed {
            ecosystem: "npm".into(),
            name: name.into(),
            version: "1.0.0".into(),
            direct: true,
            dev,
            lockfile: "package-lock.json".into(),
            via: vec![],
        };
        let vuln = |id: &str, name: &str, cve: &str| Vuln {
            id: id.into(),
            aliases: vec![cve.into()],
            severity: "moderate".into(),
            score: Some(5.3),
            affected: vec![Affected { ecosystem: "npm".into(), name: name.into(), ranges: vec![("0".into(), Some("1.2.0".into()))], ..Default::default() }],
            ..Default::default()
        };
        let mut s = State::default();
        s.folders.push(Folder {
            id: "f".into(),
            name: "shop".into(),
            scan: Scan { packages: vec![pkg("a", false), pkg("b", false), pkg("tool", true)], ..Default::default() },
            ..Default::default()
        });
        s.vulns = [("GHSA-a".to_string(), vuln("GHSA-a", "a", "CVE-1")), ("GHSA-b".to_string(), vuln("GHSA-b", "b", "CVE-2"))].into();
        s.matches = [("npm|a|1.0.0".to_string(), vec!["GHSA-a".to_string()]), ("npm|b|1.0.0".to_string(), vec!["GHSA-b".to_string()])].into();
        s.dismissed.insert(
            ranking::dismiss_key("f", "npm", "a", "GHSA-a"),
            crate::shared::triage::dismissal("not_reachable", "Our code doesn't reach it", 0, now(), None),
        );
        s
    }

    #[test]
    fn states_decisions_in_openvex() {
        let s = state();
        let doc = openvex(&s, &s.folders[0]);
        assert_eq!(doc["@context"], "https://openvex.dev/ns/v0.2.0");
        let st = doc["statements"].as_array().unwrap();
        let by = |cve: &str| st.iter().find(|x| x["vulnerability"]["name"] == cve).unwrap();
        assert_eq!(by("CVE-1")["status"], "not_affected");
        assert_eq!(by("CVE-1")["justification"], "vulnerable_code_not_in_execute_path");
        assert_eq!(by("CVE-1")["impact_statement"], "Our code doesn't reach it");
        assert_eq!(by("CVE-2")["status"], "affected");
        assert_eq!(by("CVE-2")["action_statement"], "Update to 1.2.0 or later");
        assert_eq!(by("CVE-2")["products"][0]["@id"], "pkg:npm/b@1.0.0");
    }

    #[test]
    fn lists_components_and_their_vulnerabilities_in_cyclonedx() {
        let s = state();
        let doc = cyclonedx(&s, &s.folders[0]);
        assert_eq!((doc["bomFormat"].as_str(), doc["specVersion"].as_str()), (Some("CycloneDX"), Some("1.5")));
        let comps = doc["components"].as_array().unwrap();
        assert_eq!(comps.len(), 3);
        assert_eq!(comps.iter().find(|c| c["name"] == "tool").unwrap()["scope"], "optional");
        let vulns = doc["vulnerabilities"].as_array().unwrap();
        let by = |cve: &str| vulns.iter().find(|x| x["id"] == cve).unwrap();
        assert_eq!(by("CVE-1")["analysis"], json!({ "state": "not_affected", "justification": "code_not_reachable", "detail": "Our code doesn't reach it" }));
        assert_eq!(by("CVE-2")["analysis"], json!({ "state": "in_triage", "response": ["update"] }));
        assert_eq!(by("CVE-2")["ratings"][0]["severity"], "medium");
        assert_eq!(by("CVE-2")["affects"][0]["ref"], "pkg:npm/b@1.0.0");
    }

    #[test]
    fn writes_the_chosen_file() {
        let s = state();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("shop.vex.json");
        write(&s, "f", "openvex", path.to_str().unwrap()).unwrap();
        let back: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(back["statements"].as_array().unwrap().len(), 2);
        assert!(write(&s, "gone", "openvex", "x").is_err());
        assert!(write(&s, "f", "pdf", "x").is_err());
    }
}
