//! Attack paths (README "Attack paths"): findings of one project that together make a way in, from what an outsider
//! can reach to what they would get, with the one step that breaks it. The links between the steps are inferred
//! from the files of one project, not proven, so a path is a place to look first and never a finding of its own.
use crate::features::packages::{PackageRow, Tier};
use crate::shared::findings::{Risk, rank};
use crate::shared::model::*;
use serde::Serialize;

/// Paths shown per project.
const MAX_PATHS: usize = 5;

/// One step of a path.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub text: String,
    /// What the window opens: `package:<key>` or `risk:<key>`; empty for a step that is no finding.
    pub link: String,
}

/// A possible way into one project.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AttackPath {
    pub id: String,
    pub folder_id: String,
    /// critical | high | moderate
    pub severity: &'static str,
    pub title: String,
    pub steps: Vec<Step>,
    /// The one change that breaks it.
    pub fix: String,
    /// The finding to fix, as a step's link.
    pub fix_link: String,
}

fn step(text: impl Into<String>) -> Step {
    Step { text: text.into(), link: String::new() }
}

fn of(r: &Risk) -> Step {
    Step { text: r.title.clone(), link: format!("risk:{}", r.key) }
}

/// The rule in a risk's id: `infra:docker-root:…` gives `docker-root`.
fn rule(r: &Risk) -> &str {
    r.id.split(':').nth(1).unwrap_or_default()
}

/// What an attacker who runs code in the app would get next: control of the host or cloud account, then secrets.
fn gains<'a>(risks: &[&'a Risk]) -> Vec<&'a Risk> {
    const HOST: &[&str] = &["docker-socket", "compose-privileged", "k8s-privileged", "k8s-host-path", "k8s-rbac", "tf-wildcard-iam", "docker-root", "k8s-root"];
    let host = HOST.iter().find_map(|h| risks.iter().find(|r| r.kind == "infra" && rule(r) == *h));
    let secret = risks.iter().find(|r| r.kind == "secret" && !r.id.starts_with("secret:past:") && rank(r.severity) <= 1);
    host.into_iter().chain(secret).copied().collect()
}

/// What an outsider can reach of the project, in the words of the first step.
fn doors(s: &State, f: &Folder) -> Vec<String> {
    let watched = s.endpoints.iter().filter(|e| e.folder_id == f.id && e.status == "ok").map(|e| format!("Anyone can reach {}", e.name));
    let declared = f.scan.threats.entries.iter().map(|e| format!("{} puts it on the internet ({})", e.path, e.what));
    watched.chain(declared).collect()
}

/// Whether a vulnerable package is one an outsider could plausibly use: it runs in production, the code uses it, and
/// it is serious or known to be exploited.
fn is_usable(r: &PackageRow) -> bool {
    !r.dev && !r.malware && matches!(r.tier, Tier::Act | Tier::Used) && (r.exploited || r.tier == Tier::Act || r.severity == "critical" || r.severity == "high")
}

fn paths_of(s: &State, f: &Folder, rows: &[&PackageRow], risks: &[&Risk]) -> Vec<AttackPath> {
    let mut out: Vec<AttackPath> = vec![];
    let mut push = |kind: &str, severity, title: String, steps: Vec<Step>, fix: String| {
        let fix_link = steps.iter().map(|s| s.link.clone()).find(|l| !l.is_empty()).unwrap_or_default();
        out.push(AttackPath { id: format!("{}|path|{kind}:{fix_link}", f.id), folder_id: f.id.clone(), severity, title, steps, fix, fix_link });
    };
    let gains = gains(risks);
    let beyond = |steps: &mut Vec<Step>| steps.extend(gains.iter().map(|g| of(g)));
    let infra = |rules: &[&str]| risks.iter().filter(|r| r.kind == "infra" && rules.contains(&rule(r))).copied().collect::<Vec<_>>();

    // From the internet through the app's own code or a package it uses.
    if let Some(door) = doors(s, f).first() {
        for r in rows.iter().filter(|r| is_usable(r)) {
            let called = r.advisories.iter().any(|a| a.dismissed.is_none() && a.reach.as_ref().is_some_and(|x| !x.calls.is_empty()));
            let how = if called {
                "calls an affected function of"
            } else if r.exploited {
                "uses a package attackers exploit:"
            } else {
                "uses a vulnerable version of"
            };
            let version = r.installs.first().map_or("", |i| i.version.as_str());
            let mut steps =
                vec![step(door.clone()), Step { text: format!("{} {how} {} {version}", f.name, r.name).trim_end().into(), link: format!("package:{}", r.key) }];
            beyond(&mut steps);
            let severity = if r.tier == Tier::Act && !gains.is_empty() { "critical" } else { "high" };
            let fix = r.fix.as_ref().map_or_else(
                || format!("Replace {} or stop using the affected part: there is no fixed version yet", r.name),
                |v| format!("Update {} to {v}", r.name),
            );
            push("package", severity, format!("Into {} through {}", f.name, r.name), steps, fix);
        }
        for r in risks.iter().filter(|r| r.kind == "code" && rank(r.severity) <= 1) {
            let mut steps = vec![step(door.clone()), of(r)];
            beyond(&mut steps);
            push("code", "high", format!("Into {} through its own code", f.name), steps, r.advice.clone());
        }
    }
    // Files and settings of a running address that give everything away at once.
    for r in risks.iter().filter(|r| r.kind == "endpoint" && matches!(rule(r), "env" | "git" | "actuator")) {
        let end = if rule(r) == "git" {
            "They rebuild the source code and read every secret ever committed"
        } else {
            "They sign in with the passwords and keys in it"
        };
        push("exposed", "critical", r.title.clone(), vec![step("Anyone can ask for well-known paths"), of(r), step(end)], r.advice.clone());
    }
    // From a pull request into the repository and what it publishes.
    for r in risks.iter().filter(|r| r.kind == "pipeline" && (rule(r) == "pwn-request" || (rule(r) == "injection" && r.severity == "high"))) {
        let mut steps = vec![step("Anyone can open an issue or a pull request"), of(r)];
        match risks.iter().find(|x| x.kind == "pipeline" && rule(x) == "publish-token") {
            Some(p) => steps.extend([of(p), step("They publish a version of your package with their code in it")]),
            None => steps.push(step("They read the workflow's secrets or push to the repository")),
        }
        push("pipeline", "critical", format!("Into {} through a pull request", f.name), steps, r.advice.clone());
    }
    // From the internet straight to a database or an administration port.
    for r in infra(&["tf-public-db", "tf-open-admin", "k8s-public-db"]) {
        let password = infra(&["env-secret", "tf-secret", "k8s-secret"]).first().copied();
        let mut steps = vec![step("Anyone can scan the internet for open ports"), of(r)];
        steps.extend(password.map(of));
        steps.push(step(if password.is_some() {
            "They sign in with the password from the repository"
        } else {
            "Only a password stands between them and the data"
        }));
        push("port", if password.is_some() { "critical" } else { "high" }, r.title.clone(), steps, r.advice.clone());
    }
    out.sort_by_key(|p| rank(p.severity));
    out.truncate(MAX_PATHS);
    out
}

/// The attack paths of every project, the most severe first. Findings that were set aside are no part of any.
pub fn paths(s: &State, rows: &[PackageRow], risks: &[Risk]) -> Vec<AttackPath> {
    let mut out: Vec<AttackPath> = vec![];
    for f in &s.folders {
        let mine: Vec<&PackageRow> = rows.iter().filter(|r| r.folder_id == f.id && r.tier != Tier::Dismissed).collect();
        let theirs: Vec<&Risk> = risks.iter().filter(|r| r.folder_id == f.id && r.dismissed.is_none()).collect();
        out.extend(paths_of(s, f, &mine, &theirs));
    }
    out.sort_by_key(|p| rank(p.severity));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn risk(id: &str, kind: &'static str, severity: &'static str) -> Risk {
        Risk {
            key: format!("f|risk|{id}"),
            id: id.into(),
            folder_id: "f".into(),
            kind,
            severity,
            title: id.into(),
            detail: String::new(),
            advice: "do it".into(),
            places: vec![],
            url: String::new(),
            dismissed: None,
            review: None,
            reopened: None,
            fixable: false,
        }
    }

    fn row(name: &str, tier: Tier) -> PackageRow {
        PackageRow {
            key: format!("f|npm|{name}"),
            folder_id: "f".into(),
            ecosystem: "npm".into(),
            name: name.into(),
            tier,
            reason: String::new(),
            severity: "high".into(),
            exploited: false,
            malware: false,
            epss: None,
            direct: true,
            dev: false,
            traceable: true,
            installs: vec![],
            imports: vec![],
            import_count: 0,
            fix: Some("2.0".into()),
            upgrade: None,
            unfixed: 0,
            advisories: vec![],
        }
    }

    fn state(online: bool) -> State {
        let mut f = Folder { id: "f".into(), name: "shop".into(), ..Default::default() };
        if online {
            f.scan.threats.entries.push(InfraIssue { what: "web".into(), path: "k8s/ingress.yaml".into(), ..Default::default() });
        }
        State { folders: vec![f], ..Default::default() }
    }

    fn links(p: &AttackPath) -> Vec<&str> {
        p.steps.iter().map(|s| s.link.as_str()).collect()
    }

    #[test]
    fn leads_from_the_internet_through_a_package_to_the_host() {
        let rows = [row("lodash", Tier::Act), row("deep", Tier::Indirect)];
        let risks = [risk("infra:docker-root:Dockerfile:node", "infra", "low"), risk("secret:1", "secret", "critical")];
        let got = paths(&state(true), &rows, &risks);
        assert_eq!(got.len(), 1);
        assert_eq!((got[0].severity, got[0].fix.as_str(), got[0].fix_link.as_str()), ("critical", "Update lodash to 2.0", "package:f|npm|lodash"));
        assert_eq!(links(&got[0]), ["", "package:f|npm|lodash", "risk:f|risk|infra:docker-root:Dockerfile:node", "risk:f|risk|secret:1"]);
        assert!(paths(&state(false), &rows, &risks).is_empty(), "nothing puts it on the internet");
        let mut watched = state(false);
        watched.endpoints.push(Endpoint { folder_id: "f".into(), name: "shop.test".into(), status: "ok".into(), ..Default::default() });
        assert_eq!(paths(&watched, &rows, &risks)[0].steps[0].text, "Anyone can reach shop.test");
    }

    #[test]
    fn leads_through_pull_requests_open_ports_and_exposed_files() {
        let risks = [
            risk("pipeline:pwn-request:a.yml:x", "pipeline", "critical"),
            risk("pipeline:publish-token:a.yml:npm publish", "pipeline", "low"),
            risk("infra:tf-public-db:main.tf:db", "infra", "high"),
            risk("infra:tf-secret:main.tf:db.password", "infra", "high"),
            risk("endpoint:env:https://a.test/:/.env", "endpoint", "critical"),
        ];
        let got = paths(&state(false), &[], &risks);
        assert_eq!(got.iter().map(|p| (p.severity, p.steps.len())).collect::<Vec<_>>(), [("critical", 3), ("critical", 4), ("critical", 4)]);
        let ids: std::collections::HashSet<&str> = got.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids.len(), 3);
    }

    #[test]
    fn leaves_out_what_was_set_aside() {
        let mut r = risk("pipeline:pwn-request:a.yml:x", "pipeline", "critical");
        r.dismissed = Some("Accepted risk".into());
        assert!(paths(&state(true), &[row("lodash", Tier::Dismissed)], &[r]).is_empty());
    }
}
