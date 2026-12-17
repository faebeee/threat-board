mod board;
mod engine;
mod feeds;
mod intel;
mod lockfiles;
mod model;
mod scan;
mod version;

use engine::Engine;
use model::{Folder, Settings};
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

#[tauri::command]
async fn remove_folder(engine: Eng<'_>, id: String) -> Result<(), String> {
    {
        let mut s = engine.lock();
        s.folders.retain(|f| f.id != id);
        let prefix = format!("{id}|");
        s.dismissed.retain(|k, _| !k.starts_with(&prefix));
    }
    engine.commit();
    engine.inner().clone().watch();
    Ok(())
}

/// Dismisses advisories for one package in one folder; no reason restores them.
#[tauri::command(async)]
fn set_dismissed(engine: Eng, row_key: String, advisories: Vec<String>, reason: Option<String>) {
    {
        let mut s = engine.lock();
        for advisory in advisories {
            let key = format!("{row_key}|{advisory}");
            match &reason {
                Some(r) => s.dismissed.insert(key, r.clone()),
                None => s.dismissed.remove(&key),
            };
        }
    }
    engine.commit();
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

/// Shows a file of a monitored folder in the file manager.
#[tauri::command(async)]
fn reveal(engine: Eng, folder_id: String, path: String) -> Result<(), String> {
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
            remove_folder,
            set_dismissed,
            add_source,
            remove_source,
            toggle_source,
            set_x_token,
            set_settings,
            reveal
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
