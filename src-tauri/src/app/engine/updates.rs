//! New versions of the app: asks GitHub Releases once a day whether there is one, and installs it when the user
//! asks. Releases are signed; the updater refuses a download whose signature does not match the key in
//! `tauri.conf.json`.
use super::Engine;
use crate::features::board::UpdateView;
use tauri::{Emitter, Runtime};
use tauri_plugin_updater::UpdaterExt;

impl<R: Runtime> Engine<R> {
    /// Looks for a new version, unless the user turned that off or this is a development build. A failed lookup
    /// is not reported: the next day's will do.
    pub async fn check_update(&self) {
        if cfg!(debug_assertions) || !self.lock().settings.updates {
            return;
        }
        let found = match self.app.updater() {
            Ok(u) => u.check().await,
            Err(e) => Err(e),
        };
        let found = match found {
            Ok(found) => found,
            Err(e) => {
                eprintln!("could not look for a new version: {e}");
                return;
            }
        };
        self.status().update =
            found.as_ref().map(|u| UpdateView { version: u.version.clone(), notes: u.body.clone().unwrap_or_default(), ..Default::default() });
        *self.pending_update() = found;
        let _ = self.app.emit("changed", ());
    }

    /// Downloads the new version found by `check_update`, checks its signature, installs it and restarts the app.
    pub async fn install_update(&self) -> Result<(), String> {
        let Some(update) = self.pending_update().clone() else {
            return Err("No new version is waiting. Restart the app to look again.".into());
        };
        self.set_update_state(true, None);
        if let Err(e) = update.download_and_install(|_, _| {}, || {}).await {
            let msg = format!("Version {} could not be installed: {e}. Try again later.", update.version);
            self.set_update_state(false, Some(msg.clone()));
            return Err(msg);
        }
        self.app.restart();
    }

    fn set_update_state(&self, installing: bool, error: Option<String>) {
        if let Some(u) = self.status().update.as_mut() {
            u.installing = installing;
            u.error = error;
        }
        let _ = self.app.emit("changed", ());
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;

    #[test]
    fn says_when_no_new_version_is_waiting() {
        let (engine, _dir) = engine();
        let err = tauri::async_runtime::block_on(engine.install_update()).unwrap_err();
        assert!(err.starts_with("No new version is waiting"), "{err}");
        // Development builds never ask GitHub.
        tauri::async_runtime::block_on(engine.check_update());
        assert_eq!(serde_json::to_value(engine.snapshot()).unwrap()["update"], serde_json::Value::Null);
    }
}
