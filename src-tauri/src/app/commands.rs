//! The commands the window calls, registered in `lib.rs`. Each one hands over to the engine or a feature; none
//! holds logic of its own beyond reading its arguments.
use super::engine::{Engine, Place};
use crate::features::{board, briefings, endpoints, fix, github, history, packages, projects, software, summary};
use crate::shared::model::{Settings, now};
use std::sync::Arc;
use tauri::State;

type Eng<'a> = State<'a, Arc<Engine>>;

/// Everything the board shows.
#[tauri::command(async)]
pub fn snapshot(engine: Eng) -> board::Snapshot {
    engine.snapshot()
}

/// Checks everything now.
#[tauri::command]
pub async fn refresh(engine: Eng<'_>) -> Result<(), String> {
    tokio::join!(engine.refresh(true), engine.check_services(true), engine.check_endpoints(true));
    Ok(())
}

/// Returns the id of the added folder. The scan continues in the background.
#[tauri::command(async)]
pub fn add_folder(engine: Eng, path: String) -> Result<String, String> {
    engine.add_folder(&path)
}

/// Starts monitoring a GitHub repository, given as `owner/name` or a link. Returns its id.
#[tauri::command]
pub async fn add_repo(engine: Eng<'_>, repo: String, branch: Option<String>) -> Result<String, String> {
    engine.inner().clone().add_repo(&repo, branch).await
}

/// Changes the name, importance and checks of a project.
#[tauri::command(async)]
pub fn update_project(engine: Eng, id: String, input: projects::ProjectInput) -> Result<(), String> {
    engine.update_project(&id, input)
}

/// Stops monitoring a folder or repository.
#[tauri::command(async)]
pub fn remove_folder(engine: Eng, id: String) {
    engine.remove_folder(&id);
}

/// Signs in to GitHub with the gh command line tool's token.
#[tauri::command]
pub async fn github_use_gh(engine: Eng<'_>) -> Result<(), String> {
    engine.github_use_gh().await
}

/// Signs in to GitHub with a pasted token.
#[tauri::command]
pub async fn github_set_token(engine: Eng<'_>, token: String) -> Result<(), String> {
    engine.github_set_token(&token).await
}

/// Starts device sign-in; the code to enter appears in the snapshot.
#[tauri::command]
pub async fn github_device(engine: Eng<'_>) -> Result<(), String> {
    engine.inner().clone().github_device().await
}

/// Stops waiting for device sign-in.
#[tauri::command(async)]
pub fn github_cancel_device(engine: Eng) {
    engine.github_cancel_device();
}

/// Forgets the GitHub sign-in.
#[tauri::command(async)]
pub fn github_disconnect(engine: Eng) -> Result<(), String> {
    engine.github_disconnect()
}

/// Repositories the signed-in GitHub account can read.
#[tauri::command]
pub async fn github_repos(engine: Eng<'_>) -> Result<Vec<github::RepoInfo>, String> {
    engine.github_repos().await
}

/// Dismisses advisories of one package row, or one risk with `row_key` `<folder>|risk`; no reason restores them.
#[tauri::command(async)]
pub fn set_dismissed(engine: Eng, row_key: String, advisories: Vec<String>, decision: packages::Decision) {
    engine.dismiss(&row_key, &advisories, &decision);
}

/// A prompt that asks a coding agent to fix the open findings of one project, for the user to copy.
#[tauri::command(async)]
pub fn agent_prompt(engine: Eng, folder_id: String, scope: board::PromptScope) -> Result<board::AgentPrompt, String> {
    board::agent_prompt(&engine.lock(), &folder_id, scope, now()).ok_or_else(|| "This project is no longer monitored".to_string())
}

/// Every time a version of a package was in a lockfile, as far back as the git history of each project goes.
#[tauri::command(async)]
pub fn exposure(engine: Eng, query: history::Query) -> Result<history::Answer, String> {
    if query.name.trim().is_empty() {
        return Err("Enter the name of a package".into());
    }
    Ok(history::lookup(&engine.lock(), &query))
}

/// Writes a CycloneDX SBOM or an OpenVEX file of a project to the path the user chose.
#[tauri::command(async)]
pub fn export_report(engine: Eng, folder_id: String, format: String, path: String) -> Result<(), String> {
    packages::export(&engine.lock(), &folder_id, &format, &path)
}

/// Adds a news source from a link or an X search.
#[tauri::command]
pub async fn add_source(engine: Eng<'_>, input: String) -> Result<(), String> {
    engine.add_source(&input).await
}

/// Removes a news source and its news.
#[tauri::command(async)]
pub fn remove_source(engine: Eng, id: String) {
    engine.remove_source(&id);
}

/// Turns a news source on or off.
#[tauri::command(async)]
pub fn toggle_source(engine: Eng, id: String, enabled: bool) {
    engine.toggle_source(&id, enabled);
}

/// Keeps the X API token; an empty one removes it.
#[tauri::command]
pub async fn set_x_token(engine: Eng<'_>, token: String) -> Result<(), String> {
    engine.set_x_token(&token).await
}

/// Starts tracking a piece of software in a project, from the catalog or by name. Returns its id.
#[tauri::command]
pub async fn track_software(engine: Eng<'_>, input: software::TrackInput) -> Result<String, String> {
    engine.track_software(input).await
}

/// Sets the version a project uses of tracked software, empty for the one found on this computer.
#[tauri::command]
pub async fn update_software(engine: Eng<'_>, folder_id: String, id: String, version: String) -> Result<(), String> {
    engine.update_software(&folder_id, &id, &version).await
}

/// Stops tracking a piece of software in a project; without one, software that is not connected yet.
#[tauri::command(async)]
pub fn untrack_software(engine: Eng, folder_id: String, id: String) {
    engine.untrack_software(&folder_id, &id);
}

/// Moves software without a project into the given ones.
#[tauri::command(async)]
pub fn connect_software(engine: Eng, id: String, folder_ids: Vec<String>) -> Result<(), String> {
    engine.connect_software(&id, &folder_ids)
}

/// Stops suggesting software the app found.
#[tauri::command(async)]
pub fn ignore_software(engine: Eng, id: String) {
    engine.ignore_software(&id);
}

/// Watches the status page of a service, given by name or address, for a project if one is given.
#[tauri::command]
pub async fn add_service(engine: Eng<'_>, input: String, folder_id: Option<String>) -> Result<(), String> {
    engine.add_service(&input, folder_id.as_deref()).await
}

/// Sets which projects rely on a service.
#[tauri::command(async)]
pub fn set_service_projects(engine: Eng, id: String, folder_ids: Vec<String>) -> Result<(), String> {
    engine.set_service_projects(&id, &folder_ids)
}

/// Stops watching a service.
#[tauri::command(async)]
pub fn remove_service(engine: Eng, id: String) {
    engine.remove_service(&id);
}

/// Watches one of the user's own web addresses.
#[tauri::command]
pub async fn add_endpoint(engine: Eng<'_>, input: endpoints::Input) -> Result<(), String> {
    engine.add_endpoint(input).await
}

/// Stops watching one of the user's own web addresses.
#[tauri::command(async)]
pub fn remove_endpoint(engine: Eng, id: String) {
    engine.remove_endpoint(&id);
}

/// Replaces the settings.
#[tauri::command(async)]
pub fn set_settings(engine: Eng, settings: Settings) {
    engine.set_settings(settings);
}

/// Remembers what is open now, for "what changed since".
#[tauri::command(async)]
pub fn mark_seen(engine: Eng) {
    engine.mark_seen();
}

/// Runs Trivy on an image a project uses.
#[tauri::command]
pub async fn scan_image(engine: Eng<'_>, image: String) -> Result<(), String> {
    engine.scan_image(&image).await
}

/// The local models that can word the daily briefing.
#[tauri::command]
pub async fn summary_models() -> summary::Models {
    summary::models().await
}

/// Writes the briefing of the last period now.
#[tauri::command]
pub async fn write_summary(engine: Eng<'_>) -> Result<(), String> {
    engine.write_briefing(true).await;
    Ok(())
}

/// Every installed package of every project and of this computer, for the exposure map's detail.
#[tauri::command(async)]
pub fn inventory(engine: Eng) -> Vec<packages::Inventory> {
    packages::inventory(&engine.lock())
}

/// Open vulnerable packages per project, one count per day for the last two weeks.
#[tauri::command(async)]
pub fn trends(engine: Eng) -> Vec<briefings::Trend> {
    briefings::trends(&engine.lock(), now(), 14)
}

/// Writes the weekly report, as Markdown, to the path the user chose.
#[tauri::command(async)]
pub fn save_weekly_report(engine: Eng, path: String) -> Result<(), String> {
    board::write_report(&engine.lock(), &path)
}

/// Every project's threat level over time.
#[tauri::command(async)]
pub fn threat_history(engine: Eng) -> Vec<board::LevelHistory> {
    board::level_history(&engine.lock())
}

/// Kept briefings that contain every word of the query, newest first.
#[tauri::command(async)]
pub fn briefings(engine: Eng, query: String) -> Vec<briefings::Meta> {
    engine.list_briefings(&query)
}

/// One kept briefing with its sections; None if there is none with that id.
#[tauri::command(async)]
pub fn briefing(engine: Eng, id: String) -> Option<briefings::Briefing> {
    engine.briefing(&id)
}

/// How a finding would be fixed. Changes nothing.
#[tauri::command(async)]
pub fn fix_plan(engine: Eng, target: String) -> Result<fix::PlanView, String> {
    Ok(engine.plan(&target)?.view())
}

/// Starts the fix for a finding. The UI only names the finding; the commands come from `fix::Plan`.
#[tauri::command]
pub async fn start_fix(engine: Eng<'_>, target: String, tests: bool) -> Result<String, String> {
    engine.inner().clone().start_fix(target, tests).await
}

/// Stops a running fix.
#[tauri::command(async)]
pub fn stop_fix(engine: Eng, id: String) {
    engine.stop_fix(&id);
}

/// Shows a file of a monitored folder in the file manager, or on GitHub for a repository monitored from there.
#[tauri::command(async)]
pub fn reveal(engine: Eng, folder_id: String, path: String, line: Option<usize>) -> Result<(), String> {
    match engine.place(&folder_id, &path, line)? {
        Place::File(file) => tauri_plugin_opener::reveal_item_in_dir(file).map_err(|e| e.to_string()),
        Place::Link(url) => tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string()),
    }
}
