//! The command line check (README "Check before you push"): scans one folder, asks the vulnerability databases and
//! ends with a code that a git hook or a script can act on. It starts no window and changes nothing the app saved;
//! findings that were set aside in the app stay set aside here.
use crate::features::packages::{self, Tier};
use crate::features::{reach, risks};
use crate::shared::http;
use crate::shared::model::*;
use crate::shared::text::plural;
use reqwest::Client;
use std::path::{Path, PathBuf};

/// The app's identifier, which names its data folder. The same as in `tauri.conf.json`.
const IDENTIFIER: &str = "ch.fabs.situationboard";

/// Nothing needs action.
const CLEAR: i32 = 0;
/// Something needs action now.
const FOUND: i32 = 1;
/// The folder could not be checked, so nothing is known.
const UNKNOWN: i32 = 2;

fn data_dir() -> Option<PathBuf> {
    std::env::var_os("SITUATION_BOARD_DATA").map(PathBuf::from).or_else(|| Some(dirs::data_dir()?.join(IDENTIFIER)))
}

/// What the app saved that a check needs: what was set aside, and CISA's list. Never changes the file.
fn saved(dir: Option<PathBuf>) -> State {
    let bytes = dir.and_then(|d| std::fs::read(d.join("state.json")).ok());
    let full: State = bytes.and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let settings = Settings { machine: false, ..full.settings };
    State { dismissed: full.dismissed, kev: full.kev, settings, ..Default::default() }
}

/// Matches the scanned packages against the databases.
async fn look_up(c: &Client, s: &mut State) -> Result<(), String> {
    let installed = packages::installed(s);
    if installed.is_empty() {
        return Ok(());
    }
    let matches = packages::osv_match(c, &installed).await.map_err(|e| format!("The vulnerability database (OSV) {e}"))?;
    let stale = packages::stale(s, &matches);
    let (details, failed) = packages::osv_details(c, stale).await;
    if failed > 0 {
        return Err(format!("{} could not be loaded", plural(failed, "advisory", "advisories")));
    }
    let cves = packages::apply_matches(s, matches, details);
    // These only sharpen the ranking, so the check goes on without them.
    if let Ok(e) = packages::epss(c, &cves).await {
        s.epss = e;
    }
    if let Ok(k) = packages::kev(c).await {
        s.kev = k;
    }
    s.reach = reach::run(reach::jobs(s));
    Ok(())
}

/// One line per finding that needs action: vulnerable packages in "Act now", and critical risks.
fn urgent(s: &State) -> Vec<String> {
    let mut out: Vec<String> = packages::packages(s)
        .iter()
        .filter(|r| r.tier == Tier::Act)
        .map(|r| {
            let version = r.installs.first().map_or("", |i| i.version.as_str());
            let what = r.advisories.iter().find(|a| a.tier == Tier::Act).map_or("", |a| a.summary.as_str());
            let fix = r.fix.as_ref().map_or("no fixed version yet".to_string(), |f| format!("update to {f}"));
            format!("{} {version}: {what} ({fix})", r.name)
        })
        .collect();
    out.extend(risks::risks(s).iter().filter(|r| r.dismissed.is_none() && r.severity == "critical").map(|r| {
        let place = r.places.first().map_or(String::new(), |p| if p.line > 0 { format!(" ({}:{})", p.path, p.line) } else { format!(" ({})", p.path) });
        format!("{}{place}", r.title)
    }));
    out
}

/// Checks one folder and prints the result. Returns the code to end with: 0 when nothing needs action, 1 when
/// something does, 2 when the folder could not be checked.
pub fn run(path: Option<&str>) -> i32 {
    let fail = |e: String| {
        eprintln!("Threat Board could not check this folder: {e}");
        UNKNOWN
    };
    let root = match std::fs::canonicalize(path.unwrap_or(".")) {
        Ok(r) => r,
        Err(e) => return fail(e.to_string()),
    };
    match check(&root, saved(data_dir()), |s| tauri::async_runtime::block_on(look_up(&http::client(), s))) {
        Ok(found) if found.is_empty() => {
            println!("Threat Board: nothing needs action now");
            CLEAR
        }
        Ok(found) => {
            println!("Threat Board: {} action now", plural(found.len(), "finding needs", "findings need"));
            for f in found {
                println!("  - {f}");
            }
            println!("Fix them, or set them aside in the app with a reason.");
            FOUND
        }
        Err(e) => fail(e),
    }
}

fn check(root: &Path, mut s: State, look_up: impl Fn(&mut State) -> Result<(), String>) -> Result<Vec<String>, String> {
    let scan = risks::scan_folder(root)?;
    // The id the app gives a folder on this computer, so that what was set aside there counts here.
    let id = root.to_string_lossy().into_owned();
    let name = root.file_name().map_or(id.clone(), |n| n.to_string_lossy().into_owned());
    s.folders = vec![Folder { id: id.clone(), name, path: id, scan, last_scan: now(), ..Default::default() }];
    look_up(&mut s)?;
    Ok(urgent(&s))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_urgent_findings_that_were_not_set_aside() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        std::fs::create_dir_all(root.join(".github/workflows")).unwrap();
        let workflow = "on: pull_request_target\npermissions: {}\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n        with:\n          ref: ${{ github.event.pull_request.head.sha }}\n";
        std::fs::write(root.join(".github/workflows/a.yml"), workflow).unwrap();
        let offline = |_: &mut State| Ok(());
        let got = check(&root, State::default(), offline).unwrap();
        assert_eq!(got.len(), 1);
        assert!(got[0].ends_with("(.github/workflows/a.yml:8)"), "{}", got[0]);

        let folders = vec![Folder { id: root.to_string_lossy().into_owned(), scan: risks::scan_folder(&root).unwrap(), ..Default::default() }];
        let mut s = State { folders, ..Default::default() };
        let key = risks::risks(&s).into_iter().find(|r| r.severity == "critical").unwrap().key;
        s.dismissed.insert(key, Dismissal { status: "accepted".into(), reason: "Accepted risk".into(), ..Default::default() });
        assert!(check(&root, s, offline).unwrap().is_empty());
        assert_eq!(check(&root, State::default(), |_| Err("timed out".into())).unwrap_err(), "timed out");
        assert_eq!(run(Some("/no/such/folder")), UNKNOWN);
    }

    #[test]
    fn reads_the_apps_state_without_changing_it() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("state.json");
        std::fs::write(&file, r#"{"dismissed":{"a|risk|x":"Accepted risk"},"folders":[{"id":"a"}]}"#).unwrap();
        let s = saved(Some(dir.path().into()));
        assert_eq!((s.dismissed.len(), s.folders.len(), s.settings.machine), (1, 0, false));
        std::fs::write(&file, "broken").unwrap();
        assert!(saved(Some(dir.path().into())).dismissed.is_empty());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "broken");
        assert!(include_str!("../../tauri.conf.json").contains(&format!("\"identifier\": \"{IDENTIFIER}\"")));
    }
}
