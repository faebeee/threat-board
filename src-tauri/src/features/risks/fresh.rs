//! New releases: installed versions published in the last week, because most malicious releases are found within
//! days.
use crate::shared::findings::{AddRisk, Place};
use crate::shared::model::*;
use crate::shared::naming::registry_url;
use std::collections::{HashMap, HashSet};

/// A release younger than this is called out: most malicious releases are pulled within days.
pub const FRESH_DAYS: i64 = 7;

/// One risk per installed version released in the last `FRESH_DAYS`, high when it also runs an install script.
pub fn risks(s: &State, f: &Folder, at_now: i64, add: &mut AddRisk) {
    let scripts: HashMap<(&str, &str), &Script> = f.scan.threats.scripts.iter().map(|x| ((&*x.name, &*x.version), x)).collect();
    let mut seen = HashSet::new();
    for p in &f.scan.packages {
        let Some(at) = s.releases.get(&pkg_key(&p.ecosystem, &p.name, &p.version)) else {
            continue;
        };
        let age = at_now - at;
        if age > FRESH_DAYS * 86_400 || !seen.insert((&p.ecosystem, &p.name, &p.version)) {
            continue;
        }
        let script = scripts.get(&(&*p.name, &*p.version));
        let days = age.max(0) / 86_400;
        let when = match days {
            0 => "less than a day ago".to_string(),
            1 => "1 day ago".to_string(),
            n => format!("{n} days ago"),
        };
        add(
            "release",
            format!("{}|{}@{}", p.ecosystem, p.name, p.version),
            if script.is_some() { "high" } else { "low" },
            format!("{} {} is very new", p.name, p.version),
            format!(
                "Released {when}{}. Malicious releases are usually discovered within days, so this version has had little scrutiny.",
                if script.is_some() { ", and it runs a script when it is installed" } else { "" }
            ),
            "If you don't need it yet, stay on the previous version for a week. Otherwise check the release notes and the publisher.".into(),
            vec![Place { path: p.lockfile.clone(), line: 0 }],
            registry_url(&p.ecosystem, &p.name, &p.version),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calls_out_versions_released_this_week() {
        let p = |name: &str| Installed {
            ecosystem: "npm".into(),
            name: name.into(),
            version: "1.0.0".into(),
            lockfile: "package-lock.json".into(),
            ..Default::default()
        };
        let mut f = Folder::default();
        f.scan.packages = vec![p("new"), p("new"), p("scripted"), p("old"), p("unknown")];
        f.scan.threats.scripts = vec![Script { name: "scripted".into(), version: "1.0.0".into(), ..Default::default() }];
        let at = 100 * 86_400;
        let releases =
            HashMap::from([("npm|new|1.0.0".into(), at - 3600), ("npm|scripted|1.0.0".into(), at - 2 * 86_400), ("npm|old|1.0.0".into(), at - 9 * 86_400)]);
        let s = State { releases, ..Default::default() };
        let mut got = vec![];
        risks(&s, &f, at, &mut |_, _, severity, title, detail, _, _, _| got.push((severity, title, detail.split('.').next().unwrap().to_string())));
        assert_eq!(
            got,
            [
                ("low", "new 1.0.0 is very new".to_string(), "Released less than a day ago".to_string()),
                ("high", "scripted 1.0.0 is very new".to_string(), "Released 2 days ago, and it runs a script when it is installed".to_string()),
            ]
        );
    }
}
