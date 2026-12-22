//! New versions of the app: asks the GitHub releases of the app's repository once a day whether there is a newer
//! one than this build, shows it on the board and notifies the user once per version. Releases carry no builds, so
//! the app does not install anything: the release page says what changed, and you update from a clone.
use super::Engine;
use crate::features::board::UpdateView;
use crate::shared::model::State;
use crate::shared::{http, version};
use serde_json::Value;
use std::cmp::Ordering;
use tauri::{Emitter, Runtime};
use tauri_plugin_notification::NotificationExt;

/// The latest published release of the app's repository. Drafts and pre-releases are never "latest".
pub const LATEST_RELEASE: &str = "https://api.github.com/repos/faebeee/threat-board/releases/latest";

/// The release GitHub describes in `release`, when it is newer than `current`.
pub fn newer_release(release: &Value, current: &str) -> Option<UpdateView> {
    let tag = release["tag_name"].as_str()?.trim();
    let version = tag.trim_start_matches(['v', 'V']);
    if version.is_empty() || version::compare(version, current) != Ordering::Greater {
        return None;
    }
    Some(UpdateView {
        version: version.to_string(),
        notes: release["body"].as_str().unwrap_or_default().trim().to_string(),
        url: release["html_url"].as_str().filter(|u| u.starts_with("https://github.com/")).map_or_else(|| RELEASES_PAGE.to_string(), str::to_string),
    })
}

/// Whether the user hears about `version` for the first time; it is remembered, so each version is announced once.
pub fn first_notice(state: &mut State, version: &str) -> bool {
    if state.notified_release == version {
        return false;
    }
    state.notified_release = version.to_string();
    true
}

/// Where the releases are listed, when GitHub does not link the release itself.
const RELEASES_PAGE: &str = "https://github.com/faebeee/threat-board/releases";

impl<R: Runtime> Engine<R> {
    /// Looks for a newer release, unless the user turned that off or this is a development build. A failed lookup
    /// is not reported: the next day's will do.
    pub async fn check_update(&self) {
        if cfg!(debug_assertions) || !self.lock().settings.updates {
            return;
        }
        let req = self.http.get(LATEST_RELEASE).header("Accept", "application/vnd.github+json");
        match http::get_json(req).await {
            Ok(release) => self.found_release(newer_release(&release, env!("CARGO_PKG_VERSION"))),
            Err(e) => eprintln!("could not look for a new version: GitHub {e}"),
        }
    }

    /// Shows a newer release on the board, and notifies about it unless the user was told about this version
    /// already.
    fn found_release(&self, update: Option<UpdateView>) {
        let first = update.as_ref().is_some_and(|u| first_notice(&mut self.lock(), &u.version));
        if let (true, Some(u)) = (first, update.as_ref()) {
            let body = "See what changed on the release page, then pull and run pnpm install:app to update.";
            let _ = self.app.notification().builder().title(format!("Situation Board {} is out", u.version)).body(body).show();
            self.commit();
        }
        self.status().update = update;
        let _ = self.app.emit("changed", ());
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;
    use super::*;
    use serde_json::json;

    fn release(tag: &str) -> Value {
        json!({ "tag_name": tag, "body": "## New\n- Paths view\n", "html_url": format!("https://github.com/faebeee/threat-board/releases/tag/{tag}") })
    }

    #[test]
    fn offers_only_a_newer_version() {
        let found = newer_release(&release("v0.6.0"), "0.5.0").unwrap();
        assert_eq!(found.version, "0.6.0");
        assert_eq!(found.notes, "## New\n- Paths view");
        assert_eq!(found.url, "https://github.com/faebeee/threat-board/releases/tag/v0.6.0");
        assert!(newer_release(&release("v0.5.0"), "0.5.0").is_none());
        assert!(newer_release(&release("v0.4.9"), "0.5.0").is_none());
        assert!(newer_release(&release("0.10.0"), "0.9.3").is_some());
        assert!(newer_release(&json!({ "message": "Not Found" }), "0.5.0").is_none());
    }

    #[test]
    fn links_only_to_github() {
        let mut r = release("v1.0.0");
        r["html_url"] = json!("https://example.com/phish");
        assert_eq!(newer_release(&r, "0.5.0").unwrap().url, RELEASES_PAGE);
    }

    #[test]
    fn announces_each_version_once() {
        let mut state = State::default();
        assert!(first_notice(&mut state, "0.6.0"));
        assert!(!first_notice(&mut state, "0.6.0"));
        assert!(first_notice(&mut state, "0.7.0"));
        assert_eq!(state.notified_release, "0.7.0");
    }

    #[test]
    fn shows_a_newer_release_on_the_board() {
        let (engine, _dir) = engine();
        // Announced before, so no notification is sent again.
        engine.lock().notified_release = "0.6.0".into();
        engine.found_release(newer_release(&release("v0.6.0"), "0.5.0"));
        let snapshot = serde_json::to_value(engine.snapshot()).unwrap();
        assert_eq!(snapshot["update"]["version"], "0.6.0");
        assert_eq!(snapshot["update"]["url"], "https://github.com/faebeee/threat-board/releases/tag/v0.6.0");
        engine.found_release(None);
        assert_eq!(serde_json::to_value(engine.snapshot()).unwrap()["update"], Value::Null);
        // Development builds never ask GitHub.
        tauri::async_runtime::block_on(engine.check_update());
        assert_eq!(serde_json::to_value(engine.snapshot()).unwrap()["update"], Value::Null);
    }
}
