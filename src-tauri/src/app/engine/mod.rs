//! The engine owns the state. It runs checks in the background, watches folders for changed lockfiles, keeps the
//! state on disk, and tells the window when something changed. What a check decides comes from the features; the
//! engine only puts their steps in order, one job at a time.
mod briefings;
mod checks;
mod endpoints;
mod fixes;
mod folders;
mod github;
mod news;
mod services;
mod software;
mod updates;

pub use folders::Place;

use crate::app::store;
use crate::features::{board, briefings as briefing, changes, endpoints as own_endpoints, intel, packages, posture, projects, risks};
use crate::shared::http;
use crate::shared::model::*;
use crate::shared::paths::is_skipped;
use notify::{RecursiveMode, Watcher};
use reqwest::Client;
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Runtime, Wry};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::{mpsc, watch};

/// What the engine is doing, for the status bar.
#[derive(Clone, Serialize)]
pub struct Progress {
    /// Empty when idle.
    message: String,
}

/// Owns the state and everything that changes it. One per app; commands reach it through Tauri's state.
pub struct Engine<R: Runtime = Wry> {
    app: AppHandle<R>,
    http: Client,
    /// For the user's own addresses: it stays on their hosts and reads their certificates.
    own_http: Client,
    file: PathBuf,
    state: Mutex<State>,
    /// Held while saving, so that saves reach the disk in the order they were taken.
    saving: Mutex<()>,
    /// Only one job at a time may scan or fetch.
    job: tokio::sync::Mutex<()>,
    watcher: Mutex<Option<notify::RecommendedWatcher>>,
    x_token: Mutex<Option<String>>,
    github_token: Mutex<Option<String>>,
    /// Raised to stop a device sign-in that is waiting for the user.
    device_run: std::sync::atomic::AtomicU64,
    status: Mutex<board::Status>,
    /// Image scans download a lot, so they run one after the other.
    image_job: tokio::sync::Mutex<()>,
    summary_job: tokio::sync::Mutex<()>,
    /// Every briefing written, newest first. Saved in their own file, next to the state.
    briefings: Mutex<Vec<briefing::Briefing>>,
    /// Id of the running fix, and the switch that stops it.
    fix: Mutex<Option<(String, watch::Sender<bool>)>>,
}

impl<R: Runtime> Engine<R> {
    /// Loads the state saved in `file` and cleans up after an earlier run, without starting any background work.
    pub fn new(app: AppHandle<R>, file: PathBuf) -> Self {
        let mut state = store::load(&file);
        if intel::offer_defaults(&mut state) {
            state.last_check = 0; // read the new sources right away
        }
        if state.last_cycles == 0 {
            state.last_check = 0; // saved by a version that did not look for these threats yet
        }
        store::tidy(&mut state, &file);
        let briefings = briefing::load(&store::briefings_file(&file));
        // Reading the keychain can show a system prompt, so only do it when X or GitHub is in use.
        let x_token = if state.sources.iter().any(|s| s.kind == "x") { store::read_secret(store::X_KEYCHAIN) } else { None };
        let github_token = if state.github.is_some() { store::read_secret(store::GITHUB_KEYCHAIN) } else { None };
        Self {
            app,
            http: http::client(),
            own_http: own_endpoints::client(),
            file,
            state: Mutex::new(state),
            saving: Default::default(),
            job: Default::default(),
            watcher: Default::default(),
            status: Default::default(),
            image_job: Default::default(),
            summary_job: Default::default(),
            briefings: Mutex::new(briefings),
            fix: Default::default(),
            x_token: Mutex::new(x_token),
            github_token: Mutex::new(github_token),
            device_run: Default::default(),
        }
    }

    /// Creates the engine and starts its background work: watching folders, a check whenever the interval has
    /// passed, and the daily briefing.
    pub fn start(app: AppHandle<R>, file: PathBuf) -> Arc<Self> {
        let engine = Arc::new(Self::new(app, file));
        engine.clone().watch();
        let d = engine.clone();
        tauri::async_runtime::spawn(async move {
            let mut tried: Option<Instant> = None;
            loop {
                tokio::time::sleep(Duration::from_secs(60)).await;
                let due = briefing::due(&d.lock(), &d.briefings(), now()).is_some();
                if due && tried.is_none_or(|t| t.elapsed() > Duration::from_secs(3600)) {
                    tried = Some(Instant::now());
                    d.write_briefing(false).await;
                }
            }
        });
        let u = engine.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(30)).await;
                u.check_update().await;
                tokio::time::sleep(Duration::from_secs(86_400)).await;
            }
        });
        let p = engine.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::join!(p.check_services(false), p.check_endpoints(false));
                tokio::time::sleep(Duration::from_secs(60)).await;
            }
        });
        let e = engine.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                let due = {
                    let s = e.lock();
                    now() - s.last_check >= s.settings.interval_minutes.max(5) * 60
                };
                if due {
                    e.refresh(false).await;
                }
                tokio::time::sleep(Duration::from_secs(60)).await;
            }
        });
        engine
    }

    /// The state, for reading or changing it. Call `commit` after a change.
    pub fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn status(&self) -> MutexGuard<'_, board::Status> {
        self.status.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn x_token(&self) -> Option<String> {
        self.x_token.lock().unwrap_or_else(|p| p.into_inner()).clone()
    }

    fn github_token(&self) -> Option<String> {
        self.github_token.lock().unwrap_or_else(|p| p.into_inner()).clone()
    }

    fn briefings(&self) -> MutexGuard<'_, Vec<briefing::Briefing>> {
        self.briefings.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Everything the board shows right now.
    pub fn snapshot(&self) -> board::Snapshot {
        let status = board::Status { has_x_token: self.x_token().is_some(), ..self.status().clone() };
        board::snapshot(&self.lock(), status)
    }

    /// The folder the state is kept in, where mirrors of GitHub repositories and the code rules live too.
    pub fn data_dir(&self) -> PathBuf {
        self.file.parent().map(Path::to_path_buf).unwrap_or_default()
    }

    /// Saves the state and tells the window to reload. A failed save is shown as an error, not lost. The state is
    /// only locked while it is turned into JSON, not while the files are written.
    pub fn commit(&self) {
        let _saving = self.saving.lock().unwrap_or_else(|p| p.into_inner());
        let files = store::serialize(&self.file, &mut self.lock());
        if let Err(e) = store::write(&files) {
            eprintln!("could not save state: {e}");
            let mut s = self.lock();
            store::unsaved(&mut s);
            let msg = format!("Changes could not be saved to disk: {e}");
            if !s.errors.contains(&msg) {
                s.errors.push(msg);
            }
        }
        let _ = self.app.emit("changed", ());
    }

    fn progress(&self, message: &str) {
        let _ = self.app.emit("progress", Progress { message: message.into() });
    }

    /// After a check: logs what changed for the briefings, records each project's threat level and how long its
    /// findings are open, and notifies the user about new urgent findings.
    fn notify(&self) {
        let mut s = self.lock();
        let (rows, risks) = (packages::packages(&s), risks::risks(&s));
        let quiet = changes::quiet(&s);
        briefing::record(&mut s, &rows, &risks, &quiet, now());
        board::record_levels(&mut s, &rows, &risks, now());
        posture::track(&mut s, &rows, now());
        if let Some(n) = changes::settle(&mut s, &rows, &risks, &quiet) {
            let title = if n.count == 1 { "New finding needs action".to_string() } else { format!("{} new findings need action", n.count) };
            let _ = self.app.notification().builder().title(title).body(&n.first).show();
        }
    }

    /// Remembers what is open now, so that the board can show what changed since.
    pub fn mark_seen(&self) {
        {
            let mut s = self.lock();
            let items = changes::items(&packages::packages(&s), &risks::risks(&s));
            s.seen = Some(Seen { at: now(), items });
        }
        self.commit();
    }

    /// (Re)starts file watching for the current set of local folders. A changed lockfile or watched file rescans
    /// its folder once the package manager is done writing.
    pub fn watch(self: Arc<Self>) {
        // Mirrors change only when the app fetches them, and each check does that.
        let folders: Vec<(String, PathBuf)> =
            self.lock().folders.iter().filter(|f| f.remote.is_none()).map(|f| (f.id.clone(), PathBuf::from(&f.path))).collect();
        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        let roots = folders.clone();
        let handler = move |event: notify::Result<notify::Event>| {
            let Ok(event) = event else { return };
            if event.kind.is_access() {
                return;
            }
            for path in &event.paths {
                for id in affected(&roots, path) {
                    let _ = tx.send(id);
                }
            }
        };
        let mut watcher = notify::recommended_watcher(handler).ok();
        if let Some(w) = watcher.as_mut() {
            for (_, path) in folders.iter().filter(|(_, p)| p.is_dir()) {
                let _ = w.watch(path, RecursiveMode::Recursive);
            }
        }
        // Dropping the old watcher closes its channel, which ends its task.
        *self.watcher.lock().unwrap_or_else(|p| p.into_inner()) = watcher;

        let engine = Arc::downgrade(&self);
        tauri::async_runtime::spawn(async move {
            while let Some(first) = rx.recv().await {
                // Package managers rewrite lockfiles several times; wait until they are done.
                let mut changed = HashSet::from([first]);
                while let Ok(Some(id)) = tokio::time::timeout(Duration::from_secs(2), rx.recv()).await {
                    changed.insert(id);
                }
                let Some(engine) = engine.upgrade() else {
                    return;
                };
                for id in changed {
                    engine.refresh_folder(&id).await;
                }
            }
        });
    }
}

/// Ids of the watched folders a changed file should rescan: lockfiles and files a feature watches, outside
/// installed or generated code.
fn affected(roots: &[(String, PathBuf)], path: &Path) -> Vec<String> {
    let is_lock = path.file_name().and_then(|f| f.to_str()).is_some_and(|f| projects::ecosystem(f).is_some());
    if !is_lock && !risks::is_watched(path) {
        return vec![];
    }
    roots
        .iter()
        .filter(|(_, root)| path.strip_prefix(root).is_ok_and(|rel| !rel.components().any(|c| is_skipped(&c.as_os_str().to_string_lossy()))))
        .map(|(id, _)| id.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An engine on a mock window, with its state in a temporary folder.
    pub(super) fn engine() -> (Arc<Engine<tauri::test::MockRuntime>>, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let app = tauri::test::mock_app();
        let engine = Arc::new(Engine::new(app.handle().clone(), dir.path().join("state.json")));
        // Keep the mock app alive as long as the engine uses its handle.
        std::mem::forget(app);
        (engine, dir)
    }

    #[test]
    fn rescans_folders_for_lockfiles_and_watched_files_only() {
        let roots = vec![("a".to_string(), PathBuf::from("/w/a")), ("b".to_string(), PathBuf::from("/w/b"))];
        assert_eq!(affected(&roots, Path::new("/w/a/package-lock.json")), ["a"]);
        assert_eq!(affected(&roots, Path::new("/w/b/.github/workflows/ci.yml")), ["b"]);
        assert!(affected(&roots, Path::new("/w/a/src/index.ts")).is_empty());
        assert!(affected(&roots, Path::new("/w/a/node_modules/x/package-lock.json")).is_empty());
        assert!(affected(&roots, Path::new("/elsewhere/package-lock.json")).is_empty());
    }

    #[test]
    fn saves_and_reloads_its_state() {
        let (engine, dir) = engine();
        assert!(!engine.lock().sources.is_empty(), "built-in news sources are offered");
        engine.lock().last_check = 7;
        engine.commit();
        let again = Engine::new(tauri::test::mock_app().handle().clone(), dir.path().join("state.json"));
        // A state without support dates is checked again right away.
        assert_eq!(again.lock().last_check, 0);
        assert_eq!(engine.data_dir(), dir.path());
    }

    #[test]
    fn remembers_what_was_seen() {
        let (engine, _dir) = engine();
        assert!(engine.lock().seen.is_none());
        engine.mark_seen();
        assert!(engine.lock().seen.is_some());
        let snapshot = serde_json::to_value(engine.snapshot()).unwrap();
        assert_eq!(snapshot["hasXToken"], false);
    }
}
