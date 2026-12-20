//! Past exposure: malicious versions that a lockfile held earlier in the git history and no longer does. Present
//! ones are package findings.
use super::{ended, past};
use crate::shared::findings::{AddRisk, Place};
use crate::shared::model::*;
use crate::shared::text::day;
use std::collections::HashSet;

/// Malicious versions that the lockfiles held earlier and no longer do. Present ones are package findings.
pub fn risks(s: &State, f: &Folder, add: &mut AddRisk) {
    let mut seen = HashSet::new();
    for a in s.advisories.iter().filter(|a| a.kind == "malware") {
        for p in &a.packages {
            for span in past(s, &f.id, &p.ecosystem, &p.name, &p.range) {
                if !seen.insert((a.id.clone(), span.version.clone(), span.lockfile.clone())) {
                    continue;
                }
                add(
                    "exposure",
                    format!("{}|{}@{}|{}", a.id, p.name, span.version, span.lockfile),
                    "critical",
                    format!("{} {} was in {} earlier", p.name, span.version, span.lockfile),
                    format!(
                        "GitHub reports this version as malicious. It was in the lockfile from {} to {}{}. It is gone now, but whatever installed it then may have run it.",
                        day(span.from),
                        day(span.until),
                        if span.script { ", and it runs a script when it is installed" } else { "" }
                    ),
                    "Find the computers and CI runners that installed dependencies in that time. Treat them as compromised: replace the npm, GitHub, cloud and SSH credentials they could read.".into(),
                    vec![Place { path: span.lockfile.clone(), line: 0 }],
                    a.url.clone(),
                );
            }
        }
    }
    // OSV's reports cover more registries than GitHub's list and stay findable after it scrolls past them.
    for (key, ids) in &s.past_matches {
        let mut parts = key.splitn(3, '|');
        let (Some(eco), Some(name), Some(version)) = (parts.next(), parts.next(), parts.next()) else {
            continue;
        };
        for id in ids {
            let Some(v) = s.past_vulns.get(id) else {
                continue;
            };
            let known = std::iter::once(&v.id).chain(&v.aliases);
            for span in ended(s, &f.id, eco, name, version) {
                if known.clone().any(|i| seen.contains(&(i.clone(), span.version.clone(), span.lockfile.clone()))) {
                    continue;
                }
                seen.insert((v.id.clone(), span.version.clone(), span.lockfile.clone()));
                add(
                    "exposure",
                    format!("{}|{name}@{}|{}", v.id, span.version, span.lockfile),
                    "critical",
                    format!("{name} {} was in {} earlier", span.version, span.lockfile),
                    format!(
                        "OSV reports this version as malicious. It was in the lockfile from {} to {}{}. It is gone now, but whatever installed it then may have run it.",
                        day(span.from),
                        day(span.until),
                        if span.script { ", and it runs a script when it is installed" } else { "" }
                    ),
                    "Find the computers and CI runners that installed dependencies in that time. Treat them as compromised: replace the npm, GitHub, cloud and SSH credentials they could read.".into(),
                    vec![Place { path: span.lockfile.clone(), line: 0 }],
                    format!("https://osv.dev/vulnerability/{}", v.id),
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// (title, url, detail) of every risk for folder `f`.
    fn found(s: &State) -> Vec<Found> {
        let mut out = vec![];
        risks(s, &s.folders[0], &mut |_, _, _, title, detail, _, _, url| out.push(Found { title, detail, url }));
        out
    }

    struct Found {
        title: String,
        detail: String,
        url: String,
    }

    #[test]
    fn reports_removed_versions_that_osv_calls_malicious() {
        let mut s = State::default();
        s.folders.push(Folder { id: "f".into(), ..Default::default() });
        let span = |v: &str| Span { version: v.into(), lockfile: "requirements.txt".into(), from: 100, until: 200, script: false };
        s.history.insert("f".into(), History { spans: [("PyPI|evil".to_string(), vec![span("1.0"), span("2.0")])].into(), ..Default::default() });
        s.past_matches.insert("PyPI|evil|1.0".into(), vec!["MAL-1".into()]);
        s.past_vulns.insert("MAL-1".into(), Vuln { id: "MAL-1".into(), aliases: vec!["GHSA-m".into()], malware: true, ..Default::default() });
        let got = found(&s);
        let short: Vec<_> = got.iter().map(|x| (x.title.as_str(), x.url.as_str())).collect();
        assert_eq!(short, [("evil 1.0 was in requirements.txt earlier", "https://osv.dev/vulnerability/MAL-1")]);
        assert!(got[0].detail.starts_with("OSV reports"));

        // GitHub's report of the same thing is shown once.
        let package = AdvisoryPackage { ecosystem: "PyPI".into(), name: "evil".into(), range: "= 1.0".into(), fixed: None };
        s.advisories.push(Advisory { id: "GHSA-m".into(), kind: "malware".into(), packages: vec![package], ..Default::default() });
        let got = found(&s);
        assert_eq!((got.len(), got[0].detail.starts_with("GitHub reports")), (1, true));
    }
}
