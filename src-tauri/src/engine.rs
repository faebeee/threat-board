//! Owns the state: scanning, checking, background refresh, file watching and persistence.
use crate::board::{self, Tier};
use crate::model::*;
use crate::{briefing, changes, feeds, fix, github, group, health, history, images, intel, levels, lockfiles, machine, marketplace, reach, releases, scan, summary, threats};
use notify::{RecursiveMode, Watcher};
use reqwest::Client;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::{mpsc, watch};

const MAX_ADVISORIES: usize = 600;
const MAX_NEWS: usize = 2000;
const KEYCHAIN: (&str, &str) = ("ch.fabs.situationboard", "x-api-token");
const GITHUB_KEYCHAIN: (&str, &str) = ("ch.fabs.situationboard", "github-token");

#[derive(Clone, Serialize)]
pub struct Progress {
    /// Empty when idle.
    message: String,
}

pub struct Engine {
    app: AppHandle,
    http: Client,
    file: PathBuf,
    state: Mutex<State>,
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

impl Engine {
    pub fn start(app: AppHandle, file: PathBuf) -> Arc<Self> {
        let mut state = load(&file);
        if feeds::offer_defaults(&mut state) {
            state.last_check = 0; // read the new sources right away
        }
        if state.last_cycles == 0 {
            state.last_check = 0; // saved by a version that did not look for these threats yet
        }
        tidy(&mut state, &file);
        let briefings = briefing::load(&briefings_file(&file));
        // Reading the keychain can show a system prompt, so only do it when X is in use.
        let token = if state.sources.iter().any(|s| s.kind == "x") { read_token() } else { None };
        let github = if state.github.is_some() { read_secret(GITHUB_KEYCHAIN) } else { None };
        let engine = Arc::new(Self {
            app,
            http: intel::client(),
            file,
            state: Mutex::new(state),
            job: Default::default(),
            watcher: Default::default(),
            status: Default::default(),
            image_job: Default::default(),
            summary_job: Default::default(),
            briefings: Mutex::new(briefings),
            fix: Default::default(),
            x_token: Mutex::new(token),
            github_token: Mutex::new(github),
            device_run: Default::default(),
        });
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

    pub fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn token(&self) -> Option<String> {
        self.x_token.lock().unwrap_or_else(|p| p.into_inner()).clone()
    }

    pub fn snapshot(&self) -> board::Snapshot {
        let status = board::Status { has_x_token: self.token().is_some(), ..self.status().clone() };
        board::snapshot(&self.lock(), status)
    }

    fn github_token(&self) -> Option<String> {
        self.github_token.lock().unwrap_or_else(|p| p.into_inner()).clone()
    }

    /// Where mirrors of GitHub repositories are kept.
    pub fn data_dir(&self) -> PathBuf {
        self.file.parent().map(Path::to_path_buf).unwrap_or_default()
    }

    fn briefings(&self) -> MutexGuard<'_, Vec<briefing::Briefing>> {
        self.briefings.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Briefings that contain every word of the query, newest first, without their sections.
    pub fn list_briefings(&self, query: &str) -> Vec<briefing::Meta> {
        self.briefings().iter().filter(|b| b.matches(query)).map(briefing::Briefing::meta).collect()
    }

    pub fn briefing(&self, id: &str) -> Option<briefing::Briefing> {
        self.briefings().iter().find(|b| b.id == id).cloned()
    }

    fn status(&self) -> MutexGuard<'_, board::Status> {
        self.status.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Saves and tells the UI to reload.
    pub fn commit(&self) {
        let json = serde_json::to_vec(&*self.lock()).expect("state serialises");
        let tmp = self.file.with_extension("tmp");
        let saved = std::fs::write(&tmp, json).and_then(|_| std::fs::rename(&tmp, &self.file));
        if let Err(e) = saved {
            eprintln!("could not save state: {e}");
            let mut s = self.lock();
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

    /// Full check: rescans every folder and pulls every source. X is billed per post, so background
    /// runs only include it at its own, slower interval.
    pub async fn refresh(&self, manual: bool) {
        let _job = self.job.lock().await;
        let ids: Vec<String> = self.lock().folders.iter().map(|f| f.id.clone()).collect();
        for id in &ids {
            self.scan(id).await;
        }
        self.scan_machine().await;
        let mut errors = vec![];

        self.progress("Loading new advisories");
        let (kev, reviewed, malware) = tokio::join!(
            intel::kev(&self.http),
            intel::advisories(&self.http, "reviewed"),
            intel::advisories(&self.http, "malware")
        );
        {
            let mut s = self.lock();
            match kev {
                Ok(k) => s.kev = k,
                Err(e) => errors.push(format!("CISA's exploited list {e}")),
            }
            let mut fresh = vec![];
            for (label, r) in [("advisories", reviewed), ("malware list", malware)] {
                match r {
                    Ok(list) => fresh.extend(list),
                    Err(e) => errors.push(format!("GitHub's {label} {e}")),
                }
            }
            merge_advisories(&mut s, fresh);
        }

        self.check(&mut errors).await;
        self.listings(&mut errors).await;
        self.support_dates(&mut errors).await;
        self.news(manual, &mut errors).await;
        // Asks the login shell for its PATH the first time, so keep it off the async threads.
        let trivy = tauri::async_runtime::spawn_blocking(images::has_trivy).await.unwrap_or(false);
        self.status().has_trivy = trivy;

        {
            let mut s = self.lock();
            s.last_check = now();
            s.errors = errors;
        }
        self.notify();
        self.progress("");
        self.commit();
        if self.histories(&ids).await | self.past_malware().await {
            self.notify();
            self.commit();
        }
        self.progress("");
    }

    /// Rescans one folder after it was added or one of its lockfiles changed.
    pub async fn refresh_folder(&self, id: &str) {
        let _job = self.job.lock().await;
        self.scan(id).await;
        let mut errors = vec![];
        self.check(&mut errors).await;
        self.lock().errors = errors;
        self.notify();
        self.progress("");
        self.commit();
        if self.histories(&[id.to_string()]).await | self.past_malware().await {
            self.notify();
            self.commit();
        }
        self.progress("");
    }

    /// Reads the lockfile history of folders whose HEAD or lockfiles changed. True if any changed.
    async fn histories(&self, ids: &[String]) -> bool {
        let mut changed = false;
        for id in ids {
            let found = {
                let s = self.lock();
                s.folders.iter().find(|f| &f.id == id).map(|f| (f.name.clone(), f.path.clone(), f.scan.lockfiles.clone(), s.history.get(id).cloned(), f.remote.is_some()))
            };
            let Some((name, path, locks, previous, remote)) = found else { continue };
            // A mirror has no old file contents yet; they are fetched in one go before they are read.
            let token = self.github_token().unwrap_or_default();
            if locks.is_empty() {
                continue;
            }
            self.progress(&format!("Reading the lockfile history of {name}"));
            let built = tauri::async_runtime::spawn_blocking(move || {
                let root = Path::new(&path);
                let fetch = |blobs: &[String]| {
                    if remote {
                        github::prefetch(root, blobs, &token);
                    }
                };
                history::refresh(root, &locks, previous.as_ref(), &fetch)
            })
            .await
            .ok()
            .flatten();
            if let Some(h) = built {
                self.lock().history.insert(id.clone(), h);
                changed = true;
            }
        }
        changed
    }

    /// Asks OSV whether versions that left a lockfile in the last 90 days were reported as malicious. True if
    /// the answer changed.
    async fn past_malware(&self) -> bool {
        let gone = history::recently_gone(&self.lock(), now() - history::RECENT_DAYS * 86_400);
        if gone.is_empty() {
            let mut s = self.lock();
            let had = !s.past_matches.is_empty();
            s.past_matches.clear();
            s.past_vulns.clear();
            return had;
        }
        self.progress("Checking removed versions for malware");
        let matches = match intel::osv_match(&self.http, &gone).await {
            Ok(m) => m,
            Err(e) => {
                self.lock().errors.push(format!("The check of removed versions (OSV) {e}"));
                return false;
            }
        };
        let found: HashMap<String, Vec<String>> = matches
            .into_iter()
            .map(|(k, ids)| (k, ids.into_iter().map(|(id, _)| id).filter(|id| id.starts_with("MAL-")).collect::<Vec<_>>()))
            .filter(|(_, ids)| !ids.is_empty())
            .collect();
        let missing: Vec<String> = {
            let s = self.lock();
            found.values().flatten().filter(|id| !s.past_vulns.contains_key(*id)).cloned().collect::<HashSet<_>>().into_iter().collect()
        };
        let (details, _) = intel::osv_details(&self.http, missing).await;
        let mut s = self.lock();
        s.past_vulns.extend(details.into_iter().map(|v| (v.id.clone(), v)));
        let wanted: HashSet<&String> = found.values().flatten().collect();
        s.past_vulns.retain(|id, _| wanted.contains(id));
        let changed = s.past_matches != found;
        s.past_matches = found;
        changed
    }

    /// Searches the code that imports a vulnerable package for the functions its advisories name.
    async fn reach(&self) {
        let jobs = reach::jobs(&self.lock());
        if jobs.is_empty() {
            self.lock().reach.clear();
            return;
        }
        self.progress("Looking for calls to affected functions");
        if let Ok(found) = tauri::async_runtime::spawn_blocking(move || reach::run(jobs)).await {
            self.lock().reach = found;
        }
    }

    /// Asks the marketplaces about installed extensions, when the user allowed it. Answers are kept a week.
    async fn listings(&self, errors: &mut Vec<String>) {
        let wanted: Vec<(String, String)> = {
            let s = self.lock();
            if !s.settings.machine || !s.settings.extension_lookup {
                return;
            }
            let fresh = now() - 7 * 86_400;
            let all: HashSet<(String, String)> = s.machine.extensions.iter().map(|e| (marketplace::source(&e.editor).to_string(), e.id.to_lowercase())).collect();
            all.into_iter().filter(|(src, id)| s.listings.get(&format!("{src}|{id}")).is_none_or(|l| l.checked < fresh)).collect()
        };
        if wanted.is_empty() {
            return;
        }
        self.progress("Looking up editor extensions");
        let (found, failed) = marketplace::lookup(&self.http, wanted).await;
        self.lock().listings.extend(found);
        if failed > 0 {
            errors.push(format!("{failed} editor extensions could not be looked up. Check again to retry"));
        }
    }

    /// Brings the mirror of a GitHub repository to the tip of its branch, when the branch moved.
    async fn sync_remote(&self, id: &str, path: &str, remote: Remote) -> Result<(), String> {
        let token = self.github_token().unwrap_or_default();
        let exists = Path::new(path).join(".git").is_dir();
        let etag = if exists { remote.etag.clone() } else { String::new() };
        let moved = match github::head(&self.http, &token, &remote.repo, &remote.branch, &etag).await {
            Ok(m) => m,
            Err(github::Refusal::SignedOut) => {
                self.github_signed_out();
                return Err("GitHub no longer accepts the sign-in. Connect GitHub again in Settings, Projects".into());
            }
            Err(github::Refusal::Other(e)) if token.is_empty() && remote.private => {
                return Err(format!("{e}. Connect GitHub in Settings, Projects to read private repositories"));
            }
            Err(github::Refusal::Other(e)) => return Err(e),
        };
        let update = |f: &mut Remote| f.fetched = now();
        let Some((sha, tag)) = moved.filter(|(sha, _)| !exists || *sha != remote.head) else {
            self.with_remote(id, update);
            return Ok(());
        };
        self.progress(&format!("Fetching {}", remote.repo));
        let (dir, repo, branch) = (PathBuf::from(path), remote.repo.clone(), remote.branch.clone());
        tauri::async_runtime::spawn_blocking(move || github::sync(&dir, &repo, &branch, &token))
            .await
            .unwrap_or_else(|_| Err("The fetch stopped unexpectedly".into()))?;
        self.with_remote(id, |f| {
            update(f);
            f.head = sha;
            f.etag = tag;
        });
        Ok(())
    }

    fn with_remote(&self, id: &str, change: impl FnOnce(&mut Remote)) {
        if let Some(r) = self.lock().folders.iter_mut().find(|f| f.id == id).and_then(|f| f.remote.as_mut()) {
            change(r);
        }
    }

    fn github_signed_out(&self) {
        if let Some(a) = self.lock().github.as_mut() {
            a.error = Some("GitHub no longer accepts this sign-in. It may have been revoked or expired".into());
        }
    }

    /// Checks a token with GitHub, then keeps it in the keychain.
    async fn github_connect(&self, method: &str, token: String) -> Result<(), String> {
        let login = github::login(&self.http, &token).await.map_err(|e| match e {
            github::Refusal::SignedOut => "GitHub did not accept this token. Check that it is complete and not expired".to_string(),
            github::Refusal::Other(m) => m,
        })?;
        let entry = keyring::v1::Entry::new(GITHUB_KEYCHAIN.0, GITHUB_KEYCHAIN.1).map_err(|e| e.to_string())?;
        entry.set_password(&token).map_err(|e| format!("The token could not be saved to the keychain: {e}"))?;
        *self.github_token.lock().unwrap_or_else(|p| p.into_inner()) = Some(token);
        self.lock().github = Some(GithubAccount { login, method: method.into(), error: None });
        self.status().github_device = None;
        self.commit();
        Ok(())
    }

    /// Signs in with the token of the gh command line tool.
    pub async fn github_use_gh(&self) -> Result<(), String> {
        let token = tauri::async_runtime::spawn_blocking(github::gh_token).await.map_err(|e| e.to_string())??;
        self.github_connect("gh", token).await
    }

    /// Signs in with a token the user pasted.
    pub async fn github_set_token(&self, token: &str) -> Result<(), String> {
        let token = token.trim().trim_start_matches("Bearer ").trim().to_string();
        if token.is_empty() {
            return Err("Paste a token first".into());
        }
        self.github_connect("token", token).await
    }

    /// Starts device sign-in: the code is shown in the snapshot until the user enters it on GitHub.
    pub async fn github_device(self: Arc<Self>) -> Result<(), String> {
        use std::sync::atomic::Ordering;
        let code = github::start_device(&self.http).await?;
        let run = self.device_run.fetch_add(1, Ordering::SeqCst) + 1;
        let expires = now() + code.expires_in;
        self.status().github_device = Some(board::DeviceView { user_code: code.user_code.clone(), uri: code.verification_uri.clone(), expires, error: None });
        self.commit();
        let engine = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut wait = code.interval.max(5);
            loop {
                tokio::time::sleep(Duration::from_secs(wait)).await;
                if engine.device_run.load(Ordering::SeqCst) != run {
                    return;
                }
                let failed = match github::poll_device(&engine.http, &code.device_code).await {
                    github::Poll::Pending if now() < expires => continue,
                    github::Poll::Pending => "The code expired before it was entered. Start again".to_string(),
                    github::Poll::SlowDown => {
                        wait += 5;
                        continue;
                    }
                    github::Poll::Token(t) => match engine.github_connect("device", t).await {
                        Ok(()) => return,
                        Err(e) => e,
                    },
                    github::Poll::Failed(e) => e,
                };
                if let Some(d) = engine.status().github_device.as_mut() {
                    d.error = Some(failed);
                }
                engine.commit();
                return;
            }
        });
        Ok(())
    }

    /// Stops waiting for device sign-in.
    pub fn github_cancel_device(&self) {
        self.device_run.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        self.status().github_device = None;
        self.commit();
    }

    /// Forgets the GitHub sign-in. Monitored repositories stay; private ones can't be fetched until the next sign-in.
    pub fn github_disconnect(&self) -> Result<(), String> {
        let entry = keyring::v1::Entry::new(GITHUB_KEYCHAIN.0, GITHUB_KEYCHAIN.1).map_err(|e| e.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::v1::Error::NoEntry) => {}
            Err(e) => return Err(format!("The token could not be removed from the keychain: {e}")),
        }
        *self.github_token.lock().unwrap_or_else(|p| p.into_inner()) = None;
        self.lock().github = None;
        self.commit();
        Ok(())
    }

    /// Repositories the signed-in account can read.
    pub async fn github_repos(&self) -> Result<Vec<github::RepoInfo>, String> {
        let token = self.github_token().ok_or("Connect GitHub first")?;
        github::repos(&self.http, &token).await.map_err(|e| match e {
            github::Refusal::SignedOut => {
                self.github_signed_out();
                self.commit();
                "GitHub no longer accepts the sign-in. Connect GitHub again".to_string()
            }
            github::Refusal::Other(m) => m,
        })
    }

    /// Starts monitoring a GitHub repository; its first fetch and scan continue in the background.
    pub async fn add_repo(self: Arc<Self>, input: &str, branch: Option<String>) -> Result<String, String> {
        let repo = github::repo_name(input).ok_or("Enter a repository as owner/name, or paste its GitHub link")?;
        let token = self.github_token().unwrap_or_default();
        let info = github::repo(&self.http, &token, &repo).await.map_err(|e| match e {
            github::Refusal::SignedOut => "GitHub no longer accepts the sign-in. Connect GitHub again".to_string(),
            github::Refusal::Other(m) if token.is_empty() => format!("{m}. Connect GitHub to add private repositories"),
            github::Refusal::Other(m) => m,
        })?;
        let branch = branch.map(|b| b.trim().to_string()).filter(|b| !b.is_empty()).unwrap_or(info.default_branch.clone());
        let id = format!("github:{}", info.repo);
        {
            let mut s = self.lock();
            if let Some(f) = s.folders.iter().find(|f| f.id == id) {
                return Err(format!("{} is already being monitored", f.name));
            }
            let path = github::mirror_dir(&self.data_dir(), &info.repo).to_string_lossy().into_owned();
            let remote = Remote { repo: info.repo.clone(), branch, private: info.private, ..Default::default() };
            s.folders.push(Folder { id: id.clone(), name: info.repo.clone(), path, remote: Some(remote), ..Default::default() });
            s.folders.sort_by_key(|f| f.name.to_lowercase());
        }
        self.commit();
        let engine = self.clone();
        let started = id.clone();
        tauri::async_runtime::spawn(async move { engine.refresh_folder(&started).await });
        Ok(id)
    }

    /// Checks the tools, extensions and stored credentials of this computer.
    async fn scan_machine(&self) {
        if !self.lock().settings.machine {
            return;
        }
        let Some(home) = machine::home() else { return };
        self.progress("Checking this computer");
        if let Ok(found) = tauri::async_runtime::spawn_blocking(move || machine::scan(&home)).await {
            let mut s = self.lock();
            let baselined = s.machine.baselined;
            s.machine = Machine { baselined, ..found };
        }
    }

    async fn scan(&self, id: &str) {
        let Some((name, path, remote)) =
            self.lock().folders.iter().find(|f| f.id == id).map(|f| (f.name.clone(), f.path.clone(), f.remote.clone()))
        else {
            return;
        };
        if let Some(remote) = remote
            && let Err(e) = self.sync_remote(id, &path, remote).await
        {
            if let Some(f) = self.lock().folders.iter_mut().find(|f| f.id == id) {
                f.last_scan = now();
                f.error = Some(e);
            }
            return;
        }
        self.progress(&format!("Scanning {name}"));
        let result = tauri::async_runtime::spawn_blocking(move || scan::scan(Path::new(&path)))
            .await
            .unwrap_or_else(|_| Err("The scan stopped unexpectedly".into()));
        if let Some(f) = self.lock().folders.iter_mut().find(|f| f.id == id) {
            f.last_scan = now();
            match result {
                Ok(scan) => {
                    f.scan = scan;
                    f.error = None;
                }
                // Keep the previous result: an unmounted drive should not look like a clean bill of health.
                Err(e) => f.error = Some(e),
            }
        }
    }

    /// Matches all installed packages against OSV and loads details for anything new.
    async fn check(&self, errors: &mut Vec<String>) {
        let packages: Vec<(String, String, String)> = {
            let s = self.lock();
            let machine = s.machine_folder();
            let unique: HashSet<_> = s
                .folders
                .iter()
                .chain(machine.as_ref())
                .flat_map(|f| &f.scan.packages)
                .map(|p| (p.ecosystem.clone(), p.name.clone(), p.version.clone()))
                .collect();
            unique.into_iter().collect()
        };
        if packages.is_empty() {
            return;
        }
        self.progress(&format!("Checking {} packages", packages.len()));
        let matches = match intel::osv_match(&self.http, &packages).await {
            Ok(m) => m,
            Err(e) => {
                errors.push(format!("The vulnerability database (OSV) {e}, so results may be out of date"));
                return;
            }
        };
        let wanted: HashMap<&str, &str> =
            matches.values().flatten().map(|(id, modified)| (id.as_str(), modified.as_str())).collect();
        let stale: Vec<String> = {
            let s = self.lock();
            wanted
                .iter()
                .filter(|(id, modified)| {
                    s.vulns.get(**id).is_none_or(|v| v.modified.get(..19) != modified.get(..19) || v.parsed < intel::PARSER)
                })
                .map(|(id, _)| id.to_string())
                .collect()
        };
        if !stale.is_empty() {
            self.progress(&format!("Loading {} advisories", stale.len()));
        }
        let (details, failed) = intel::osv_details(&self.http, stale).await;
        if failed > 0 {
            errors.push(format!("{failed} advisories could not be loaded. Check again to retry"));
        }
        let cves: Vec<String> = {
            let mut s = self.lock();
            s.vulns.retain(|id, _| wanted.contains_key(id.as_str()));
            s.vulns.extend(details.into_iter().map(|v| (v.id.clone(), v)));
            s.matches = matches.iter().map(|(k, v)| (k.clone(), v.iter().map(|(id, _)| id.clone()).collect())).collect();
            threats::filter_actions(&mut s);
            let cves: HashSet<String> = s.vulns.values().filter_map(|v| v.cve().map(str::to_string)).collect();
            cves.into_iter().collect()
        };
        match intel::epss(&self.http, &cves).await {
            Ok(e) => self.lock().epss = e,
            Err(e) => errors.push(format!("Exploit predictions (EPSS) {e}")),
        }
        self.reach().await;
        self.release_dates(&packages).await;
        self.package_health().await;
    }

    /// What deps.dev knows about direct dependencies and vulnerable packages, at most once a week each.
    async fn package_health(&self) {
        let wanted = {
            let mut s = self.lock();
            let machine = s.machine_folder();
            let installed: HashSet<String> =
                s.folders.iter().chain(machine.as_ref()).flat_map(|f| &f.scan.packages).map(|p| format!("{}|{}", p.ecosystem, p.name)).collect();
            s.health.retain(|k, _| installed.contains(k));
            if !s.settings.package_health {
                return;
            }
            let private = releases::Private::read(s.folders.iter().map(|f| Path::new(&f.path)));
            health::wanted(&s, &private, now())
        };
        if wanted.is_empty() {
            return;
        }
        self.progress(&format!("Checking the health of {} packages", wanted.len()));
        let found = health::lookup(&self.http, wanted, now()).await;
        self.lock().health.extend(found);
    }

    /// Release dates never change, so each version is looked up once. Failures are tried again next time.
    async fn release_dates(&self, packages: &[(String, String, String)]) {
        let wanted = {
            let mut s = self.lock();
            let installed: HashSet<String> = packages.iter().map(|(e, n, v)| pkg_key(e, n, v)).collect();
            s.releases.retain(|k, _| installed.contains(k));
            if !s.settings.release_dates {
                return;
            }
            let private = releases::Private::read(s.folders.iter().map(|f| Path::new(&f.path)));
            releases::wanted(packages, &s.releases, &private)
        };
        if wanted.is_empty() {
            return;
        }
        self.progress(&format!("Looking up {} release dates", wanted.len()));
        let (dates, _) = releases::lookup(&self.http, wanted).await;
        self.lock().releases.extend(dates);
    }

    /// Support dates change rarely, so once a day is enough.
    async fn support_dates(&self, errors: &mut Vec<String>) {
        if now() - self.lock().last_cycles < 86_400 {
            return;
        }
        self.progress("Loading support dates");
        let (cycles, failed) = threats::cycles(&self.http).await;
        let mut s = self.lock();
        s.cycles.extend(cycles);
        if failed == 0 {
            s.last_cycles = now();
        } else {
            errors.push(format!("{failed} support dates from endoflife.date could not be loaded"));
        }
    }

    async fn news(&self, manual: bool, errors: &mut Vec<String>) {
        self.progress("Reading news sources");
        let token = self.token();
        let (sources, include_x) = {
            let s = self.lock();
            let due = now() - s.last_x_check >= s.settings.x_interval_minutes.max(15) * 60;
            (s.sources.clone(), manual || due)
        };
        let has_x = sources.iter().any(|s| s.kind == "x" && s.enabled);
        let jobs = sources.into_iter().filter(|s| s.enabled && (s.kind != "x" || include_x)).map(|source| {
            let token = token.clone();
            async move {
                let result = self.fetch(&source, token.as_deref()).await;
                (source.id, result)
            }
        });
        let results = futures::future::join_all(jobs).await;
        let mut s = self.lock();
        if has_x && include_x {
            s.last_x_check = now();
        }
        let mut failed = 0;
        for (id, result) in results {
            let Some(source) = s.sources.iter_mut().find(|x| x.id == id) else { continue };
            match result {
                Ok((items, newest)) => {
                    source.error = None;
                    source.last_fetch = now();
                    source.since_id = newest.or(source.since_id.take());
                    merge_news(&mut s, items);
                }
                Err(e) => {
                    source.error = Some(e);
                    failed += 1;
                }
            }
        }
        group::assign(&mut s.news);
        if failed > 0 {
            errors.push(format!(
                "{failed} news {} could not be read. See Sources",
                if failed == 1 { "source" } else { "sources" }
            ));
        }
    }

    async fn fetch(&self, source: &Source, token: Option<&str>) -> intel::Res<(Vec<NewsItem>, Option<String>)> {
        if source.kind == "x" {
            let token = token.ok_or("Needs an X API token")?;
            feeds::fetch_x(&self.http, source, token).await
        } else {
            feeds::fetch_rss(&self.http, source).await.map(|i| (i, None))
        }
    }

    pub async fn add_source(&self, input: &str) -> Result<(), String> {
        let (source, items) = match feeds::interpret(input)? {
            feeds::Input::Web(url) => feeds::discover(&self.http, &url).await?,
            feeds::Input::X { name, query } => {
                let mut source = feeds::new_source("x", &name, &query);
                let mut items = vec![];
                if self.token().is_none() {
                    *self.x_token.lock().unwrap_or_else(|p| p.into_inner()) = read_token();
                }
                if let Some(token) = self.token() {
                    let (posts, newest) = feeds::fetch_x(&self.http, &source, &token).await?;
                    items = posts;
                    source.since_id = newest;
                    source.last_fetch = now();
                } else {
                    source.error = Some("Needs an X API token".into());
                }
                (source, items)
            }
        };
        {
            let mut s = self.lock();
            if s.sources.iter().any(|x| x.id == source.id) {
                return Err(format!("{} is already in your sources", source.name));
            }
            s.sources.push(source);
            merge_news(&mut s, items);
            group::assign(&mut s.news);
        }
        self.commit();
        Ok(())
    }

    /// An empty token removes the stored one.
    pub async fn set_x_token(&self, token: &str) -> Result<(), String> {
        let token = token.trim().trim_start_matches("Bearer ").to_string();
        let entry = keyring::v1::Entry::new(KEYCHAIN.0, KEYCHAIN.1).map_err(|e| e.to_string())?;
        if token.is_empty() {
            match entry.delete_credential() {
                Ok(()) | Err(keyring::v1::Error::NoEntry) => {}
                Err(e) => return Err(format!("The token could not be removed from the keychain: {e}")),
            }
        } else {
            entry.set_password(&token).map_err(|e| format!("The token could not be saved to the keychain: {e}"))?;
        }
        *self.x_token.lock().unwrap_or_else(|p| p.into_inner()) = Some(token).filter(|t| !t.is_empty());
        let mut errors = vec![];
        if self.token().is_some() {
            let _job = self.job.lock().await;
            self.news(true, &mut errors).await;
            self.progress("");
        }
        self.commit();
        Ok(())
    }

    fn notify(&self) {
        let mut s = self.lock();
        let (rows, risks) = (board::packages(&s), threats::risks(&s));
        let mut urgent: Vec<(String, String, String)> = rows
            .iter()
            .flat_map(|r| {
                r.advisories
                    .iter()
                    .filter(|a| a.tier == Tier::Act)
                    .map(|a| (format!("{}|{}", r.key, a.id), r.folder_id.clone(), format!("{}: {}", r.name, a.summary)))
            })
            .collect();
        let serious = risks.iter().filter(|r| r.dismissed.is_none() && matches!(r.severity, "critical" | "high"));
        urgent.extend(serious.map(|r| (r.key.clone(), r.folder_id.clone(), r.title.clone())));
        // After an update the app may know risks it did not look for before. They are not new.
        let upgraded = s.seen.is_none();
        let mut quiet: HashSet<String> = s.folders.iter().filter(|f| !f.baselined).map(|f| f.id.clone()).collect();
        if !s.machine.baselined {
            quiet.insert(MACHINE.into());
        }
        briefing::record(&mut s, &rows, &risks, &quiet, now());
        levels::record(&mut s, &rows, &risks, now());
        let fresh: Vec<&(String, String, String)> =
            urgent.iter().filter(|(key, folder, _)| !s.notified.contains(key) && !quiet.contains(folder)).collect();
        if s.settings.notifications && !fresh.is_empty() && !upgraded {
            let title = match fresh.len() {
                1 => "New finding needs action".to_string(),
                n => format!("{n} new findings need action"),
            };
            let _ = self.app.notification().builder().title(title).body(&fresh[0].2).show();
        }
        s.notified = urgent.into_iter().map(|(k, ..)| k).collect();
        let checked: Vec<String> = s
            .folders
            .iter()
            .filter(|f| {
                f.last_scan > 0
                    && f.scan.packages.iter().all(|p| s.matches.contains_key(&pkg_key(&p.ecosystem, &p.name, &p.version)))
            })
            .map(|f| f.id.clone())
            .collect();
        let mut fresh: Vec<String> =
            s.folders.iter().filter(|f| checked.contains(&f.id) && (upgraded || !f.baselined)).map(|f| f.id.clone()).collect();
        for f in s.folders.iter_mut().filter(|f| checked.contains(&f.id)) {
            f.baselined = true;
        }
        let machine_checked = s.machine.scanned > 0
            && s.machine.packages.iter().all(|p| s.matches.contains_key(&pkg_key(&p.ecosystem, &p.name, &p.version)));
        if machine_checked && (upgraded || !s.machine.baselined) {
            s.machine.baselined = true;
            fresh.push(MACHINE.into());
        }
        changes::baseline(&mut s, &fresh, &changes::items(&rows, &risks));
    }

    pub fn mark_seen(&self) {
        {
            let mut s = self.lock();
            let items = changes::items(&board::packages(&s), &threats::risks(&s));
            s.seen = Some(Seen { at: now(), items });
        }
        self.commit();
    }

    pub async fn scan_image(&self, image: &str) -> Result<(), String> {
        if !self.lock().folders.iter().any(|f| f.scan.threats.images.iter().any(|i| i.image == image)) {
            return Err("This image is not used in your projects".into());
        }
        self.lock().image_scans.entry(image.into()).or_default().running = true;
        self.commit();
        let _job = self.image_job.lock().await;
        let result = images::scan(image).await;
        {
            let mut s = self.lock();
            let used: HashSet<String> =
                s.folders.iter().flat_map(|f| &f.scan.threats.images).map(|i| i.image.clone()).collect();
            s.image_scans.insert(image.into(), result);
            s.image_scans.retain(|k, _| used.contains(k));
        }
        self.commit();
        Ok(())
    }

    /// Writes the daily summary with a model on this computer.
    /// Writes the briefing for the last complete period, the 24 hours up to the set time of day, and keeps it.
    /// A local model words its headline and main points when one is set up; without one the app's wording stays.
    pub async fn write_briefing(&self, manual: bool) {
        let Ok(_job) = self.summary_job.try_lock() else { return };
        self.status().writing_summary = true;
        let _ = self.app.emit("changed", ());
        let (settings, mut b) = {
            let s = self.lock();
            let to = briefing::period_end(now(), s.settings.briefing_minute);
            (s.settings.clone(), board::briefing(&s, briefing::period_start(to), to))
        };
        let facts = briefing::facts(&b);
        let mut error = None;
        if settings.summary_provider != "off" && !facts.is_empty() {
            match summary::write(&settings, facts).await {
                Ok(w) => {
                    if !w.headline.is_empty() {
                        b.headline = w.headline;
                    }
                    b.points = w.points;
                    b.model = w.model;
                }
                Err(e) => error = Some(e),
            }
        }
        b.written = now();
        {
            let mut status = self.status();
            status.writing_summary = false;
            status.summary_error = error;
        }
        if !manual && settings.notifications && (b.counts.new > 0 || b.counts.open > 0) {
            let _ = self.app.notification().builder().title("Your daily briefing").body(&b.headline).show();
        }
        self.lock().summary = Some(Summary { at: b.written, headline: b.headline.clone(), points: b.points.clone(), model: b.model.clone(), briefing: b.id.clone() });
        let saved = {
            let mut list = self.briefings();
            briefing::keep(&mut list, b);
            briefing::save(&briefings_file(&self.file), &list)
        };
        if let Err(e) = saved {
            self.status().summary_error = Some(e);
        }
        self.commit();
    }

    /// The steps that fix a package row or a risk.
    pub fn plan(&self, target: &str) -> Result<fix::Plan, String> {
        let s = self.lock();
        let plan = if target.contains("|risk|action:") {
            threats::risks(&s).iter().find(|r| r.key == target).and_then(|r| fix::for_action(&s, r))
        } else {
            board::packages(&s).iter().find(|r| r.key == target).map(|r| fix::for_package(&s, r))
        };
        let mut plan: fix::Plan = plan.ok_or("This finding no longer exists")?;
        if let Some(r) = s.folders.iter().find(|f| f.id == plan.folder_id()).and_then(|f| f.remote.as_ref()) {
            plan.block(format!("{} is monitored from GitHub, so there is no checkout here to change. Run the command in your own copy of the repository", r.repo));
        }
        Ok(plan)
    }

    pub async fn start_fix(self: Arc<Self>, target: String, tests: bool) -> Result<String, String> {
        let plan = self.plan(&target)?;
        let mut run = plan.start();
        run.target = target.clone();
        let id = run.id.clone();
        let (stop, stopped) = watch::channel(false);
        {
            let mut current = self.fix.lock().unwrap_or_else(|p| p.into_inner());
            if current.is_some() {
                return Err("Another fix is still running".into());
            }
            *current = Some((id.clone(), stop));
        }
        {
            let mut s = self.lock();
            s.fixes.retain(|f| f.target != target);
            s.fixes.insert(0, run.clone());
            s.fixes.truncate(20);
        }
        self.commit();
        let temp = self.file.with_file_name("worktrees").join(&id);
        let _ = std::fs::create_dir_all(temp.parent().unwrap());
        tauri::async_runtime::spawn(async move {
            let live = Mutex::new((run, Instant::now()));
            let tell = |e: fix::Event| {
                let mut l = live.lock().unwrap_or_else(|p| p.into_inner());
                let quick = matches!(e, fix::Event::Line(_)) && l.1.elapsed() < Duration::from_millis(200);
                match e {
                    fix::Event::Branch(b) => l.0.branch = b,
                    fix::Event::Message(m) => l.0.message = m,
                    fix::Event::Line(line) => {
                        l.0.log.push_str(&line);
                        l.0.log.push('\n');
                        keep_end(&mut l.0.log, 16_000);
                    }
                }
                if !quick {
                    l.1 = Instant::now();
                    let _ = self.app.emit("fix", &l.0);
                }
            };
            let (status, message) = fix::execute(plan, tests, temp, stopped, tell).await;
            let mut run = live.into_inner().unwrap_or_else(|p| p.into_inner()).0;
            run.status = status.into();
            run.message = message;
            run.finished = now();
            let _ = self.app.emit("fix", &run);
            if let Some(f) = self.lock().fixes.iter_mut().find(|f| f.id == run.id) {
                *f = run;
            }
            *self.fix.lock().unwrap_or_else(|p| p.into_inner()) = None;
            self.commit();
        });
        Ok(id)
    }

    pub fn stop_fix(&self, id: &str) {
        if let Some((current, stop)) = &*self.fix.lock().unwrap_or_else(|p| p.into_inner())
            && current == id
        {
            let _ = stop.send(true);
        }
    }

    /// (Re)starts file watching for the current set of folders.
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
                let is_lock = path.file_name().and_then(|f| f.to_str()).is_some_and(|f| lockfiles::ecosystem(f).is_some());
                if !is_lock && !threats::is_watched(path) {
                    continue;
                }
                for (id, root) in &roots {
                    if let Ok(rel) = path.strip_prefix(root)
                        && !rel.components().any(|c| scan::is_skipped(&c.as_os_str().to_string_lossy()))
                    {
                        let _ = tx.send(id.clone());
                    }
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
                let Some(engine) = engine.upgrade() else { return };
                for id in changed {
                    engine.refresh_folder(&id).await;
                }
            }
        });
    }
}

fn read_token() -> Option<String> {
    read_secret(KEYCHAIN)
}

fn read_secret((service, name): (&str, &str)) -> Option<String> {
    keyring::v1::Entry::new(service, name).ok()?.get_password().ok().filter(|t| !t.is_empty())
}

fn keep_end(text: &mut String, max: usize) {
    if text.len() > max {
        let cut = (text.len() - max..).find(|i| text.is_char_boundary(*i)).unwrap_or(0);
        text.drain(..cut);
    }
}

/// Once a day, after the chosen hour and the first complete check.
/// Briefings are kept next to the state, in a file of their own: they only grow, and the state is saved often.
fn briefings_file(state: &Path) -> PathBuf {
    state.with_file_name("briefings.json")
}

/// Cleans up after work that was cut off when the app ended.
fn tidy(s: &mut State, file: &Path) {
    for f in s.fixes.iter_mut().filter(|f| f.status == "running") {
        f.status = "error".into();
        f.message = "The app was closed before this was done".into();
    }
    for i in s.image_scans.values_mut() {
        i.running = false;
    }
    // Only holds the temporary worktrees this app made. Git forgets missing ones by itself.
    let _ = std::fs::remove_dir_all(file.with_file_name("worktrees"));
}

fn load(file: &Path) -> State {
    let Ok(bytes) = std::fs::read(file) else { return State::default() };
    serde_json::from_slice(&bytes).unwrap_or_else(|e| {
        let backup = file.with_extension("unreadable.json");
        let _ = std::fs::rename(file, &backup);
        State {
            errors: vec![format!("Saved data could not be read ({e}) and was moved to {}", backup.display())],
            ..Default::default()
        }
    })
}

fn merge_advisories(s: &mut State, fresh: Vec<Advisory>) {
    // Exploited products outside the package ecosystems, such as browsers and firewalls.
    let since = (chrono::Utc::now() - chrono::Duration::days(60)).format("%Y-%m-%d").to_string();
    let exploited: Vec<Advisory> = s
        .kev
        .iter()
        .filter(|(_, k)| k.added >= since)
        .map(|(cve, k)| Advisory {
            id: cve.clone(),
            cve: Some(cve.clone()),
            summary: k.name.clone(),
            description: k.description.clone(),
            severity: "unknown".into(),
            kind: "exploited".into(),
            published: k.added.clone(),
            url: format!("https://nvd.nist.gov/vuln/detail/{cve}"),
            packages: vec![],
        })
        .collect();
    let mut all: HashMap<String, Advisory> =
        s.advisories.drain(..).filter(|a| a.kind != "exploited").map(|a| (a.id.clone(), a)).collect();
    all.extend(fresh.into_iter().map(|a| (a.id.clone(), a)));
    let covered: HashSet<String> = all.values().filter_map(|a| a.cve.clone()).collect();
    let mut list: Vec<Advisory> = all.into_values().collect();
    list.sort_by(|a, b| b.published.cmp(&a.published));
    // Malware entries arrive in bulk; cap them separately so they do not push out everything else.
    let (mut malware, mut rest) = (0, 0);
    list.retain(|a| {
        let n = if a.kind == "malware" { &mut malware } else { &mut rest };
        *n += 1;
        *n <= MAX_ADVISORIES / 2
    });
    list.extend(exploited.into_iter().filter(|a| !covered.contains(&a.id)));
    list.sort_by(|a, b| b.published.cmp(&a.published));
    s.advisories = list;
}

fn merge_news(s: &mut State, items: Vec<NewsItem>) {
    let oldest = now() - feeds::KEEP_DAYS * 86_400;
    let mut by_id: HashMap<String, NewsItem> = s.news.drain(..).map(|n| (n.id.clone(), n)).collect();
    for mut i in items {
        // Entries without a date get the time of their first appearance; keep that stable.
        if let Some(known) = by_id.get(&i.id) {
            i.published = i.published.min(known.published);
        }
        by_id.insert(i.id.clone(), i);
    }
    let mut list: Vec<NewsItem> = by_id.into_values().filter(|n| n.published >= oldest).collect();
    list.sort_by(|a, b| b.published.cmp(&a.published).then_with(|| a.id.cmp(&b.id)));
    list.truncate(MAX_NEWS);
    s.news = list;

}
