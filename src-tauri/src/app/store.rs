//! Where the engine keeps things on disk and in the keychain, and how it recovers from a run that was cut off.
use crate::features::{code, software};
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

/// Files the state is saved in, each with what to write to it.
pub type Files = Vec<(PathBuf, Vec<u8>)>;

/// Opengrep's results, kept next to the state: they are large and change at most once a day.
pub fn code_scans_file(state: &Path) -> PathBuf {
    state.with_file_name("code-scans.json")
}

/// The lockfile history, kept next to the state: it is large and changes only when a project's git history moves.
pub fn history_file(state: &Path) -> PathBuf {
    state.with_file_name("history.json")
}

fn move_aside(file: &Path, e: &serde_json::Error, errors: &mut Vec<String>) {
    let backup = file.with_extension("unreadable.json");
    let _ = std::fs::rename(file, &backup);
    errors.push(format!("Saved data could not be read ({e}) and was moved to {}", backup.display()));
}

/// Reads one part of the state from its own file. None when there is no file yet.
fn load_part<T: serde::de::DeserializeOwned + Default>(file: &Path, errors: &mut Vec<String>) -> Option<Part<T>> {
    let bytes = std::fs::read(file).ok()?;
    Some(match serde_json::from_slice::<T>(&bytes) {
        Ok(v) => Part::from(v),
        Err(e) => {
            move_aside(file, &e, errors);
            let mut empty = Part::from(T::default());
            empty.touch();
            empty
        }
    })
}

/// Reads the saved state. An unreadable file is moved aside and reported, so that nothing is silently lost. Code
/// scans and history that an earlier version kept inside the state file are moved to their own files.
pub fn load(file: &Path) -> State {
    let bytes = std::fs::read(file).ok();
    let mut s = match bytes.as_deref().map(serde_json::from_slice::<State>) {
        None => State::default(),
        Some(Ok(s)) => s,
        Some(Err(e)) => {
            let mut s = State::default();
            move_aside(file, &e, &mut s.errors);
            s
        }
    };
    let code_scans = load_part(&code_scans_file(file), &mut s.errors);
    let history = load_part(&history_file(file), &mut s.errors);
    let mut legacy = None;
    if code_scans.is_none() || history.is_none() {
        legacy = bytes.as_deref().and_then(|b| serde_json::from_slice::<serde_json::Value>(b).ok());
    }
    let mut old = |field: &str| legacy.as_mut().map(|v| v[field].take()).unwrap_or_default();
    s.code_scans = code_scans.unwrap_or_else(|| {
        let mut p = Part::from(code::upgrade(old("code_scans")));
        p.touch();
        p
    });
    s.history = history.unwrap_or_else(|| {
        let mut p = Part::from(serde_json::from_value::<std::collections::HashMap<String, History>>(old("history")).unwrap_or_default());
        p.touch();
        p
    });
    code::upgrade_dismissals(&mut s);
    software::connect_used(&mut s);
    s
}

/// Turns the state into the files to write: the state file always, each part only when it changed since the last
/// call. Runs under the state's lock; `write` does not need it.
pub fn serialize(file: &Path, s: &mut State) -> Files {
    let mut out = vec![(file.to_path_buf(), serde_json::to_vec(&*s).expect("state serialises"))];
    if s.code_scans.take_changed() {
        out.push((code_scans_file(file), serde_json::to_vec(&*s.code_scans).expect("code scans serialise")));
    }
    if s.history.take_changed() {
        out.push((history_file(file), serde_json::to_vec(&*s.history).expect("history serialises")));
    }
    out
}

/// Marks every part as changed, so the next save writes them again after a failed one.
pub fn unsaved(s: &mut State) {
    s.code_scans.touch();
    s.history.touch();
}

/// Writes each file through a temporary file, so that a crash never leaves half a file.
pub fn write(files: &Files) -> std::io::Result<()> {
    for (file, bytes) in files {
        let tmp = file.with_extension("tmp");
        std::fs::write(&tmp, bytes).and_then(|_| std::fs::rename(&tmp, file))?;
    }
    Ok(())
}

/// Saves the state at once, under the caller's lock.
#[cfg(test)]
pub fn save(file: &Path, s: &mut State) -> std::io::Result<()> {
    write(&serialize(file, s))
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
        let mut s = State { last_check: 42, ..Default::default() };
        s.history.insert("f".into(), History { commits: 3, ..Default::default() });
        save(&file, &mut s).unwrap();
        let back = load(&file);
        assert_eq!((back.last_check, back.history["f"].commits), (42, 3));
        assert!(!file.with_extension("tmp").exists());
        assert!(!String::from_utf8(std::fs::read(&file).unwrap()).unwrap().contains("commits"), "the history has its own file");
    }

    #[test]
    fn writes_a_part_only_after_it_changed() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("state.json");
        let mut s = load(&file);
        let written = |files: &Files| files.iter().map(|(f, _)| f.file_name().unwrap().to_string_lossy().into_owned()).collect::<Vec<_>>();
        assert_eq!(written(&serialize(&file, &mut s)), ["state.json", "code-scans.json", "history.json"]);
        assert_eq!(written(&serialize(&file, &mut s)), ["state.json"]);
        let _ = s.history.get("f");
        assert_eq!(written(&serialize(&file, &mut s)), ["state.json"], "reading is not a change");
        s.code_scans.insert("f".into(), CodeScan::default());
        assert_eq!(written(&serialize(&file, &mut s)), ["state.json", "code-scans.json"]);
        unsaved(&mut s);
        assert_eq!(written(&serialize(&file, &mut s)).len(), 3);
    }

    #[test]
    fn moves_parts_out_of_a_state_saved_by_an_earlier_version() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("state.json");
        let old = serde_json::json!({
            "last_check": 7,
            "history": { "f": { "commits": 4 } },
            "code_scans": { "f": { "checked": 9, "issues": [{ "rule": "opengrep:Users.x.opengrep-rules.js.security.y", "title": "Y", "path": "a.js", "line": 1 }] } },
            "dismissed": { "f|risk|opengrep:Users.x.opengrep-rules.js.security.y": { "reason": "fine" } }
        });
        std::fs::write(&file, old.to_string()).unwrap();
        let mut s = load(&file);
        assert_eq!((s.last_check, s.history["f"].commits, s.code_scans["f"].issues[0].rule.as_str()), (7, 4, "opengrep:js.security.y"));
        assert!(s.dismissed.contains_key("f|risk|opengrep:js.security.y"));
        save(&file, &mut s).unwrap();
        let again = load(&file);
        assert_eq!((again.history["f"].commits, again.code_scans["f"].checked), (4, 9));
        assert!(!std::fs::read_to_string(&file).unwrap().contains("issues"));
    }

    #[test]
    fn moves_an_unreadable_part_aside() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("state.json");
        std::fs::write(history_file(&file), "{not json").unwrap();
        let s = load(&file);
        assert!(s.errors[0].starts_with("Saved data could not be read"));
        assert!(dir.path().join("history.unreadable.json").exists());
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
