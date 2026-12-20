//! Where the engine keeps things on disk and in the keychain, and how it recovers from a run that was cut off.
use crate::shared::model::*;
use std::path::{Path, PathBuf};

/// Keychain entry of the X API token.
pub const X_KEYCHAIN: (&str, &str) = ("ch.fabs.situationboard", "x-api-token");
/// Keychain entry of the GitHub token.
pub const GITHUB_KEYCHAIN: (&str, &str) = ("ch.fabs.situationboard", "github-token");

/// A secret from the keychain, or None when there is none or it is empty.
pub fn read_secret((service, name): (&str, &str)) -> Option<String> {
    keyring::v1::Entry::new(service, name).ok()?.get_password().ok().filter(|t| !t.is_empty())
}

/// Saves a secret in the keychain, or removes it when `value` is empty.
pub fn write_secret((service, name): (&str, &str), value: &str) -> Result<(), String> {
    let entry = keyring::v1::Entry::new(service, name).map_err(|e| e.to_string())?;
    if value.is_empty() {
        match entry.delete_credential() {
            Ok(()) | Err(keyring::v1::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("The token could not be removed from the keychain: {e}")),
        }
    } else {
        entry.set_password(value).map_err(|e| format!("The token could not be saved to the keychain: {e}"))
    }
}

/// Reads the saved state. An unreadable file is moved aside and reported, so that nothing is silently lost.
pub fn load(file: &Path) -> State {
    let Ok(bytes) = std::fs::read(file) else {
        return State::default();
    };
    serde_json::from_slice(&bytes).unwrap_or_else(|e| {
        let backup = file.with_extension("unreadable.json");
        let _ = std::fs::rename(file, &backup);
        State { errors: vec![format!("Saved data could not be read ({e}) and was moved to {}", backup.display())], ..Default::default() }
    })
}

/// Writes the state through a temporary file, so that a crash never leaves half a file.
pub fn save(file: &Path, s: &State) -> std::io::Result<()> {
    let json = serde_json::to_vec(s).expect("state serialises");
    let tmp = file.with_extension("tmp");
    std::fs::write(&tmp, json).and_then(|_| std::fs::rename(&tmp, file))
}

/// Briefings are kept next to the state, in a file of their own: they only grow, and the state is saved often.
pub fn briefings_file(state: &Path) -> PathBuf {
    state.with_file_name("briefings.json")
}

/// Where fixes make their temporary worktrees.
pub fn worktrees(state: &Path) -> PathBuf {
    state.with_file_name("worktrees")
}

/// Cleans up after work that was cut off when the app ended.
pub fn tidy(s: &mut State, file: &Path) {
    for f in s.fixes.iter_mut().filter(|f| f.status == "running") {
        f.status = "error".into();
        f.message = "The app was closed before this was done".into();
    }
    for i in s.image_scans.values_mut() {
        i.running = false;
    }
    // Only holds the temporary worktrees this app made. Git forgets missing ones by itself.
    let _ = std::fs::remove_dir_all(worktrees(file));
}

/// Shortens a log from the front to at most `max` bytes, on a character boundary.
pub fn keep_end(text: &mut String, max: usize) {
    if text.len() > max {
        let cut = (text.len() - max..).find(|i| text.is_char_boundary(*i)).unwrap_or(0);
        text.drain(..cut);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_and_loads_the_state() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("state.json");
        assert!(load(&file).folders.is_empty());
        let s = State { last_check: 42, ..Default::default() };
        save(&file, &s).unwrap();
        assert_eq!(load(&file).last_check, 42);
        assert!(!file.with_extension("tmp").exists());
    }

    #[test]
    fn moves_an_unreadable_state_aside() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("state.json");
        std::fs::write(&file, "{not json").unwrap();
        let s = load(&file);
        assert!(s.errors[0].starts_with("Saved data could not be read"));
        assert!(dir.path().join("state.unreadable.json").exists() && !file.exists());
    }

    #[test]
    fn ends_work_that_was_cut_off() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("state.json");
        std::fs::create_dir_all(worktrees(&file).join("x")).unwrap();
        let mut s = State::default();
        s.fixes.push(FixRun { status: "running".into(), ..Default::default() });
        s.image_scans.insert("node".into(), ImageScan { running: true, ..Default::default() });
        tidy(&mut s, &file);
        assert_eq!((s.fixes[0].status.as_str(), s.image_scans["node"].running), ("error", false));
        assert!(!worktrees(&file).exists());
        assert_eq!(briefings_file(&file), dir.path().join("briefings.json"));
    }

    #[test]
    fn keeps_the_end_of_a_log() {
        let mut log = "ab€cd".to_string();
        keep_end(&mut log, 3);
        assert_eq!(log, "cd");
        let mut short = "abc".to_string();
        keep_end(&mut short, 10);
        assert_eq!(short, "abc");
    }
}
