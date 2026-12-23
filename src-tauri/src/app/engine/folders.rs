//! The monitored folders and what the user decides about them: adding and removing folders, setting findings
//! aside, settings, and which file a finding points to.
use super::Engine;
use crate::features::{github, machine, packages, projects, services, software};
use crate::shared::model::*;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::Runtime;

/// Where to show a file a finding points to.
#[derive(Debug, PartialEq)]
pub enum Place {
    /// A file on this computer, to show in the file manager.
    File(PathBuf),
    /// A file of a repository monitored from GitHub, to open in the browser.
    Link(String),
}

impl<R: Runtime> Engine<R> {
    /// Starts monitoring a local folder and returns its id. The first scan continues in the background.
    pub fn add_folder(self: &Arc<Self>, path: &str) -> Result<String, String> {
        let dir = std::fs::canonicalize(path).map_err(|e| format!("This folder can't be opened: {e}"))?;
        if !dir.is_dir() {
            return Err("Choose a folder, not a file".into());
        }
        let path = dir.to_string_lossy().into_owned();
        {
            let mut s = self.lock();
            if let Some(f) = s.folders.iter().find(|f| f.path == path) {
                return Err(format!("{} is already being monitored", f.name));
            }
            let name = dir.file_name().map_or(path.clone(), |n| n.to_string_lossy().into_owned());
            s.folders.push(Folder { id: path.clone(), name, path: path.clone(), ..Default::default() });
            projects::sort(&mut s.folders);
        }
        self.commit();
        self.clone().watch();
        let engine = self.clone();
        let id = path.clone();
        tauri::async_runtime::spawn(async move { engine.refresh_folder(&id).await });
        Ok(path)
    }

    /// Stops monitoring a folder and forgets everything about it. The mirror of a GitHub repository is the app's
    /// own copy, so it is deleted too; a local folder is left alone.
    pub fn remove_folder(self: &Arc<Self>, id: &str) {
        {
            let mut s = self.lock();
            if let Some(f) = s.folders.iter().find(|f| f.id == id && f.remote.is_some()) {
                let mirror = PathBuf::from(&f.path);
                if mirror.starts_with(self.data_dir().join("repos")) {
                    let _ = std::fs::remove_dir_all(mirror);
                }
            }
            s.folders.retain(|f| f.id != id);
            let prefix = format!("{id}|");
            s.dismissed.retain(|k, _| !k.starts_with(&prefix));
            s.history.remove(id);
            s.code_scans.remove(id);
            s.past_secrets.remove(id);
            s.repo_settings.remove(id);
            s.endpoints.retain(|e| e.folder_id != id);
            software::forget_project(&mut s, id);
            services::forget_project(&mut s, id);
            s.fixes.retain(|f| f.folder_id != id);
            if let Some(seen) = &mut s.seen {
                seen.items.retain(|_, i| i.folder_id != id);
            }
        }
        self.commit();
        self.clone().watch();
    }

    /// Changes the name, importance and checks of a project, and runs the checks that were just turned on.
    pub fn update_project(self: &Arc<Self>, id: &str, input: projects::ProjectInput) -> Result<(), String> {
        let more = projects::update(&mut self.lock(), id, input)?;
        self.commit();
        if more {
            let engine = self.clone();
            let id = id.to_string();
            tauri::async_runtime::spawn(async move { engine.refresh_folder(&id).await });
        }
        Ok(())
    }

    /// Sets findings aside, or restores them. See `packages::dismiss`.
    pub fn dismiss(&self, row_key: &str, advisories: &[String], decision: &packages::Decision) {
        packages::dismiss(&mut self.lock(), row_key, advisories, decision, now());
        self.commit();
    }

    /// Replaces the settings.
    pub fn set_settings(&self, settings: Settings) {
        self.lock().settings = settings;
        self.commit();
    }

    /// Where a file named by a finding is, refusing anything outside what the app monitors.
    pub fn place(&self, folder_id: &str, path: &str, line: Option<usize>) -> Result<Place, String> {
        let s = self.lock();
        if folder_id == MACHINE {
            let known = machine::places(&s.machine).contains(path);
            let home = machine::home().filter(|_| known).ok_or("That file was not found by the check of this computer")?;
            return Ok(Place::File(machine::expand(&home, path)));
        }
        let folder = s.folders.iter().find(|f| f.id == folder_id);
        if let Some(r) = folder.and_then(|f| f.remote.as_ref()) {
            if path.split('/').any(|p| p == "..") {
                return Err("That file is not in a monitored repository".into());
            }
            return Ok(Place::Link(github::file_url(r, path, line.unwrap_or(0))));
        }
        let file = Path::new(folder_id).join(path);
        if folder.is_none() || path.split(['/', '\\']).any(|p| p == "..") || !file.starts_with(folder_id) {
            return Err("That file is not in a monitored folder".into());
        }
        Ok(Place::File(file))
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;
    use super::*;

    #[test]
    fn adds_and_removes_a_folder_with_what_belongs_to_it() {
        let (engine, dir) = engine();
        let project = dir.path().join("shop");
        std::fs::create_dir(&project).unwrap();
        let id = engine.add_folder(project.to_str().unwrap()).unwrap();
        assert_eq!(engine.lock().folders[0].name, "shop");
        assert!(engine.add_folder(project.to_str().unwrap()).unwrap_err().contains("already being monitored"));
        assert!(engine.add_folder(dir.path().join("state.json").to_str().unwrap()).is_err());

        engine.lock().dismissed.insert(format!("{id}|npm|a|GHSA-1"), Dismissal::default());
        engine.lock().dismissed.insert("other|npm|a|GHSA-1".into(), Dismissal::default());
        engine.lock().products.push(Product { id: "docker".into(), folder_id: id.clone(), ..Default::default() });
        engine.lock().services.push(Service { id: "p".into(), folder_ids: vec![id.clone()], ..Default::default() });
        let input = projects::ProjectInput { name: "Web shop".into(), importance: Importance::Critical, ..Default::default() };
        engine.update_project(&id, input).unwrap();
        assert_eq!(engine.lock().folders[0].name, "Web shop");
        engine.remove_folder(&id);
        let s = engine.lock();
        assert!(s.folders.is_empty() && s.products.is_empty());
        assert!(s.services[0].folder_ids.is_empty(), "a service stays watched without its project");
        assert_eq!(s.dismissed.keys().collect::<Vec<_>>(), ["other|npm|a|GHSA-1"]);
        assert!(project.exists(), "a local folder is never deleted");
    }

    #[test]
    fn points_only_to_files_of_monitored_folders() {
        let (engine, _dir) = engine();
        engine.lock().folders.push(Folder { id: "/w/shop".into(), path: "/w/shop".into(), ..Default::default() });
        let remote = Remote { repo: "o/r".into(), branch: "main".into(), ..Default::default() };
        engine.lock().folders.push(Folder { id: "github:o/r".into(), remote: Some(remote), ..Default::default() });
        assert_eq!(engine.place("/w/shop", "src/a.ts", None), Ok(Place::File("/w/shop/src/a.ts".into())));
        assert!(engine.place("/w/shop", "../secret", None).is_err());
        assert!(engine.place("/w/other", "a.ts", None).is_err());
        assert!(matches!(engine.place("github:o/r", "a.ts", Some(3)), Ok(Place::Link(url)) if url.contains("o/r")));
        assert!(engine.place("github:o/r", "../a", None).is_err());
        assert!(engine.place(MACHINE, "~/.npmrc", None).is_err());
    }

    #[test]
    fn dismisses_and_saves_settings() {
        let (engine, _dir) = engine();
        let decision = packages::Decision { reason: Some("Not used".into()), status: "other".into(), review_days: 0 };
        engine.dismiss("f|risk", &["secret:x".into()], &decision);
        assert!(engine.lock().dismissed.contains_key("f|risk|secret:x"));
        engine.set_settings(Settings { interval_minutes: 99, ..Default::default() });
        assert_eq!(engine.lock().settings.interval_minutes, 99);
    }
}
