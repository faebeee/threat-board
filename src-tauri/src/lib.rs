//! Situation Board's backend. It watches project folders, matches their lockfiles against published
//! vulnerabilities, ranks security news by how much it concerns that code, and keeps everything on this computer.
//!
//! - `shared`: types and helpers every part uses. It depends on nothing else here.
//! - `features`: one module per part of the board, each with its own tests. Features use `shared` and each other,
//!   without cycles.
//! - `app`: the engine that runs the checks and owns the state, and the commands the window calls.
mod app;
#[cfg(test)]
mod conventions;
mod features;
mod shared;

use app::commands::*;
use app::engine::Engine;
use tauri::Manager;

/// Starts the app: plugins, the engine and its background checks, and the commands the window calls.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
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
            stop_fix,
            install_update,
            agent_prompt,
            track_software,
            update_software,
            untrack_software,
            ignore_software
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
