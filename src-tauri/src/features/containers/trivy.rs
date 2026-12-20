//! Checks the system packages inside container images with Trivy, if the user has it installed.
//! Trivy runs on this computer: it downloads the image and its vulnerability list, and matches them here.
use super::parse::is_image;
use crate::shared::findings;
use crate::shared::model::*;
use crate::shared::tools;
use serde_json::Value;
use std::path::Path;
use std::time::Duration;

/// Whether Trivy is installed.
pub fn has_trivy() -> bool {
    tools::find("trivy").is_some()
}

/// Lists the vulnerable system packages inside an image with Trivy. Trivy downloads the image and its database,
/// so this can take minutes; a failure is part of the result.
pub async fn scan(image: &str) -> ImageScan {
    let failed = |e: String| ImageScan { at: now(), error: Some(e), ..Default::default() };
    if !is_image(image) {
        return failed("This image reference can't be scanned".into());
    }
    let args = ["image", "--quiet", "--scanners", "vuln", "--format", "json", "--timeout", "14m", image];
    match tools::output("trivy", &args, Path::new("/"), Duration::from_secs(15 * 60)).await {
        Ok(json) => serde_json::from_str(&json).map_or_else(|_| failed("Trivy sent an unreadable answer".into()), |v| parse(&v)),
        Err(e) => failed(e),
    }
}

fn parse(v: &Value) -> ImageScan {
    let text = |v: &Value| v.as_str().unwrap_or_default().to_string();
    let mut all: Vec<ImageVuln> = v["Results"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|r| r["Vulnerabilities"].as_array().into_iter().flatten())
        .map(|x| ImageVuln {
            id: text(&x["VulnerabilityID"]),
            package: text(&x["PkgName"]),
            installed: text(&x["InstalledVersion"]),
            fixed: text(&x["FixedVersion"]),
            severity: match x["Severity"].as_str() {
                Some("CRITICAL") => "critical",
                Some("HIGH") => "high",
                Some("MEDIUM") => "moderate",
                Some("LOW") => "low",
                _ => "unknown",
            }
            .into(),
            title: text(&x["Title"]).chars().take(200).collect(),
        })
        .collect();
    let count = |s: &str| all.iter().filter(|x| x.severity == s).count();
    let (critical, high) = (count("critical"), count("high"));
    let fixable = all.iter().filter(|x| !x.fixed.is_empty()).count();
    let other = all.len() - critical - high;
    all.sort_by(|a, b| (findings::rank(&a.severity), a.fixed.is_empty(), &a.package).cmp(&(findings::rank(&b.severity), b.fixed.is_empty(), &b.package)));
    all.truncate(60);
    ImageScan { at: now(), critical, high, other, fixable, top: all, ..Default::default() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_trivy_reports() {
        let s = parse(&serde_json::json!({"Results": [{"Target": "os"}, {"Vulnerabilities": [
            {"VulnerabilityID": "CVE-2", "PkgName": "b", "InstalledVersion": "1", "Severity": "CRITICAL"},
            {"VulnerabilityID": "CVE-1", "PkgName": "z", "InstalledVersion": "1", "FixedVersion": "2", "Severity": "CRITICAL"},
            {"VulnerabilityID": "CVE-3", "PkgName": "a", "InstalledVersion": "1", "FixedVersion": "2", "Severity": "MEDIUM"}]}]}));
        assert_eq!((s.critical, s.high, s.other, s.fixable), (2, 0, 1, 2));
        assert_eq!(s.top.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), ["CVE-1", "CVE-2", "CVE-3"]);
    }
}
