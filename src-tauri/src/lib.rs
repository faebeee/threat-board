mod board;
mod briefing;
mod changes;
mod engine;
mod export;
mod feeds;
mod fix;
mod github;
mod group;
mod health;
mod history;
mod images;
mod intel;
mod levels;
mod lockfiles;
mod machine;
mod marketplace;
mod model;
mod reach;
mod releases;
mod report;
mod scan;
mod summary;
mod threats;
mod tools;
mod triage;
mod version;

use engine::Engine;
use model::{Basis, Folder, MACHINE, Settings};
use std::path::Path;
use std::sync::Arc;
use tauri::{Manager, State};

type Eng<'a> = State<'a, Arc<Engine>>;

#[tauri::command(async)]
fn snapshot(engine: Eng) -> board::Snapshot {
    engine.snapshot()
}

#[tauri::command]
async fn refresh(engine: Eng<'_>) -> Result<(), String> {
    engine.refresh(true).await;
    Ok(())
}

/// Returns the id of the added folder. The scan continues in the background.
#[tauri::command]
async fn add_folder(engine: Eng<'_>, path: String) -> Result<String, String> {
    let dir = std::fs::canonicalize(&path).map_err(|e| format!("This folder can't be opened: {e}"))?;
    if !dir.is_dir() {
        return Err("Choose a folder, not a file".into());
    }
    let path = dir.to_string_lossy().into_owned();
    {
        let mut s = engine.lock();
        if let Some(f) = s.folders.iter().find(|f| f.path == path) {
            return Err(format!("{} is already being monitored", f.name));
        }
        let name = dir.file_name().map_or(path.clone(), |n| n.to_string_lossy().into_owned());
        s.folders.push(Folder { id: path.clone(), name, path: path.clone(), ..Default::default() });
        s.folders.sort_by_key(|f| f.name.to_lowercase());
    }
    engine.commit();
    let engine = engine.inner().clone();
    engine.clone().watch();
    let id = path.clone();
    tauri::async_runtime::spawn(async move { engine.refresh_folder(&id).await });
    Ok(path)
}

/// Starts monitoring a GitHub repository, given as `owner/name` or a link. Returns its id.
#[tauri::command]
async fn add_repo(engine: Eng<'_>, repo: String, branch: Option<String>) -> Result<String, String> {
    let engine = engine.inner().clone();
    engine.add_repo(&repo, branch).await
}

#[tauri::command]
async fn github_use_gh(engine: Eng<'_>) -> Result<(), String> {
    engine.github_use_gh().await
}

#[tauri::command]
async fn github_set_token(engine: Eng<'_>, token: String) -> Result<(), String> {
    engine.github_set_token(&token).await
}

/// Starts device sign-in; the code to enter appears in the snapshot.
#[tauri::command]
async fn github_device(engine: Eng<'_>) -> Result<(), String> {
    engine.inner().clone().github_device().await
}

#[tauri::command]
fn github_cancel_device(engine: Eng) {
    engine.github_cancel_device();
}

#[tauri::command]
fn github_disconnect(engine: Eng) -> Result<(), String> {
    engine.github_disconnect()
}

#[tauri::command]
async fn github_repos(engine: Eng<'_>) -> Result<Vec<github::RepoInfo>, String> {
    engine.github_repos().await
}

#[tauri::command]
async fn remove_folder(engine: Eng<'_>, id: String) -> Result<(), String> {
    {
        let mut s = engine.lock();
        // The mirror of a GitHub repository is the app's own copy, so it goes too.
        if let Some(f) = s.folders.iter().find(|f| f.id == id && f.remote.is_some()) {
            let mirror = std::path::PathBuf::from(&f.path);
            if mirror.starts_with(engine.data_dir().join("repos")) {
                let _ = std::fs::remove_dir_all(mirror);
            }
        }
        s.folders.retain(|f| f.id != id);
        let prefix = format!("{id}|");
        s.dismissed.retain(|k, _| !k.starts_with(&prefix));
        s.history.remove(&id);
        s.fixes.retain(|f| f.folder_id != id);
        if let Some(seen) = &mut s.seen {
            seen.items.retain(|_, i| i.folder_id != id);
        }
    }
    engine.commit();
    engine.inner().clone().watch();
    Ok(())
}

/// How a finding is set aside. No reason restores it.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Decision {
    reason: Option<String>,
    /// not_reachable | mitigated | wrong_match | accepted | planned | other
    #[serde(default)]
    status: String,
    /// 0 for no review date.
    #[serde(default)]
    review_days: i64,
}

/// Dismisses advisories of one package row, or one risk with `row_key` `<folder>|risk`. The facts of
/// the day are recorded, so that the finding opens again when they get worse.
#[tauri::command(async)]
fn set_dismissed(engine: Eng, row_key: String, advisories: Vec<String>, decision: Decision) {
    {
        let mut s = engine.lock();
        let rows = if decision.reason.is_some() && !row_key.ends_with("|risk") { board::packages(&s) } else { vec![] };
        let row = rows.iter().find(|r| r.key == row_key);
        for advisory in advisories {
            let key = format!("{row_key}|{advisory}");
            let Some(reason) = &decision.reason else {
                s.dismissed.remove(&key);
                continue;
            };
            let basis = row.and_then(|r| {
                let f = r.advisories.iter().find(|a| a.id == advisory)?;
                let called = f.reach.as_ref().is_some_and(|x| !x.calls.is_empty());
                Some(Basis { imported: r.imports.iter().any(|i| !i.test), called, kev: f.kev.is_some(), epss: f.epss })
            });
            let d = triage::dismissal(&decision.status, reason, decision.review_days, model::now(), basis);
            s.dismissed.insert(key, d);
        }
    }
    engine.commit();
}

/// Every time a version of a package was in a lockfile, as far back as the git history of each project goes.
#[tauri::command(async)]
fn exposure(engine: Eng, query: history::Query) -> Result<history::Answer, String> {
    if query.name.trim().is_empty() {
        return Err("Enter the name of a package".into());
    }
    Ok(history::lookup(&engine.lock(), &query))
}

/// Writes a CycloneDX SBOM or an OpenVEX file of a project to the path the user chose.
#[tauri::command(async)]
fn export_report(engine: Eng, folder_id: String, format: String, path: String) -> Result<(), String> {
    export::write(&engine.lock(), &folder_id, &format, &path)
}

#[tauri::command]
async fn add_source(engine: Eng<'_>, input: String) -> Result<(), String> {
    engine.add_source(&input).await
}

#[tauri::command(async)]
fn remove_source(engine: Eng, id: String) {
    {
        let mut s = engine.lock();
        s.sources.retain(|x| x.id != id);
        s.news.retain(|n| n.source_id != id);
    }
    engine.commit();
}

#[tauri::command(async)]
fn toggle_source(engine: Eng, id: String, enabled: bool) {
    if let Some(s) = engine.lock().sources.iter_mut().find(|x| x.id == id) {
        s.enabled = enabled;
    }
    engine.commit();
}

#[tauri::command]
async fn set_x_token(engine: Eng<'_>, token: String) -> Result<(), String> {
    engine.set_x_token(&token).await
}

#[tauri::command(async)]
fn set_settings(engine: Eng, settings: Settings) {
    engine.lock().settings = settings;
    engine.commit();
}

#[tauri::command(async)]
fn mark_seen(engine: Eng) {
    engine.mark_seen();
}

#[tauri::command]
async fn scan_image(engine: Eng<'_>, image: String) -> Result<(), String> {
    engine.scan_image(&image).await
}

#[tauri::command]
async fn summary_models() -> summary::Models {
    summary::models().await
}

#[tauri::command]
async fn write_summary(engine: Eng<'_>) -> Result<(), String> {
    engine.write_briefing(true).await;
    Ok(())
}

/// Every installed package of every project and of this computer, for the exposure map's detail.
#[tauri::command(async)]
fn inventory(engine: Eng) -> Vec<board::Inventory> {
    board::inventory(&engine.lock())
}

/// Open vulnerable packages per project, one count per day for the last two weeks.
#[tauri::command(async)]
fn trends(engine: Eng) -> Vec<briefing::Trend> {
    briefing::trends(&engine.lock(), model::now(), 14)
}

/// Writes the weekly report, as Markdown, to the path the user chose.
#[tauri::command(async)]
fn save_weekly_report(engine: Eng, path: String) -> Result<(), String> {
    report::write(&engine.lock(), &path)
}

/// Every project's threat level over time.
#[tauri::command(async)]
fn threat_history(engine: Eng) -> Vec<levels::LevelHistory> {
    levels::list(&engine.lock())
}

/// Kept briefings that contain every word of the query, newest first.
#[tauri::command(async)]
fn briefings(engine: Eng, query: String) -> Vec<briefing::Meta> {
    engine.list_briefings(&query)
}

/// One kept briefing with its sections; None if there is none with that id.
#[tauri::command(async)]
fn briefing(engine: Eng, id: String) -> Option<briefing::Briefing> {
    engine.briefing(&id)
}

/// How a finding would be fixed. Changes nothing.
#[tauri::command(async)]
fn fix_plan(engine: Eng, target: String) -> Result<fix::PlanView, String> {
    Ok(engine.plan(&target)?.view())
}

/// The UI only names the finding; the commands come from `fix::Plan`.
#[tauri::command]
async fn start_fix(engine: Eng<'_>, target: String, tests: bool) -> Result<String, String> {
    engine.inner().clone().start_fix(target, tests).await
}

#[tauri::command(async)]
fn stop_fix(engine: Eng, id: String) {
    engine.stop_fix(&id);
}

/// Shows a file of a monitored folder in the file manager, or on GitHub for a repository monitored from there.
#[tauri::command(async)]
fn reveal(engine: Eng, folder_id: String, path: String, line: Option<usize>) -> Result<(), String> {
    if folder_id == MACHINE {
        let known = machine::places(&engine.lock().machine).contains(&path);
        let home = machine::home().filter(|_| known).ok_or("That file was not found by the check of this computer")?;
        return tauri_plugin_opener::reveal_item_in_dir(machine::expand(&home, &path)).map_err(|e| e.to_string());
    }
    let remote = engine.lock().folders.iter().find(|f| f.id == folder_id).and_then(|f| f.remote.clone());
    if let Some(r) = remote {
        if path.split('/').any(|p| p == "..") {
            return Err("That file is not in a monitored repository".into());
        }
        return tauri_plugin_opener::open_url(github::file_url(&r, &path, line.unwrap_or(0)), None::<&str>).map_err(|e| e.to_string());
    }
    let known = engine.lock().folders.iter().any(|f| f.id == folder_id);
    let file = Path::new(&folder_id).join(path);
    if !known || !file.starts_with(&folder_id) {
        return Err("That file is not in a monitored folder".into());
    }
    tauri_plugin_opener::reveal_item_in_dir(file).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // SITUATION_BOARD_DATA allows running against a separate data set.
            let dir = match std::env::var_os("SITUATION_BOARD_DATA") {
                Some(d) => d.into(),
                None => app.path().app_data_dir()?,
            };
            std::fs::create_dir_all(&dir)?;
            app.manage(Engine::start(app.handle().clone(), dir.join("state.json")));
            Ok(())
        })
        .on_window_event(|_window, _event| {
            // On macOS closing the window keeps the app monitoring; quit with Cmd+Q.
            #[cfg(target_os = "macos")]
            if let tauri::WindowEvent::CloseRequested { api, .. } = _event {
                api.prevent_close();
                let _ = _window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            snapshot,
            refresh,
            add_folder,
            add_repo,
            remove_folder,
            github_use_gh,
            github_set_token,
            github_device,
            github_cancel_device,
            github_disconnect,
            github_repos,
            set_dismissed,
            exposure,
            export_report,
            add_source,
            remove_source,
            toggle_source,
            set_x_token,
            set_settings,
            reveal,
            mark_seen,
            scan_image,
            summary_models,
            write_summary,
            briefings,
            briefing,
            trends,
            threat_history,
            save_weekly_report,
            inventory,
            fix_plan,
            start_fix,
            stop_fix
        ])
        .build(tauri::generate_context!())
        .expect("error while building the application");
    app.run(|_app, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event
            && let Some(w) = _app.get_webview_window("main")
        {
            let _ = w.show();
            let _ = w.set_focus();
        }
    });
}
