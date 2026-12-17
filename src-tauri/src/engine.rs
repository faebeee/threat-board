//! Owns the state: scanning, checking, background refresh, file watching and persistence.
use crate::board::{self, Tier};
use crate::model::*;
use crate::{feeds, intel, lockfiles, scan};
use notify::{RecursiveMode, Watcher};
use reqwest::Client;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::mpsc;

const MAX_ADVISORIES: usize = 600;
const MAX_NEWS: usize = 2000;
const KEYCHAIN: (&str, &str) = ("ch.fabs.situationboard", "x-api-token");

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
}

impl Engine {
    pub fn start(app: AppHandle, file: PathBuf) -> Arc<Self> {
        let mut state = load(&file);
        if feeds::offer_defaults(&mut state) {
            state.last_check = 0; // read the new sources right away
        }
        // Reading the keychain can show a system prompt, so only do it when X is in use.
        let token = if state.sources.iter().any(|s| s.kind == "x") { read_token() } else { None };
        let engine = Arc::new(Self {
            app,
            http: intel::client(),
            file,
            state: Mutex::new(state),
            job: Default::default(),
            watcher: Default::default(),
            x_token: Mutex::new(token),
        });
        engine.clone().watch();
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
        let token = self.token().is_some();
        board::snapshot(&self.lock(), token)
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
        for id in ids {
            self.scan(&id).await;
        }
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
        self.news(manual, &mut errors).await;

        {
            let mut s = self.lock();
            s.last_check = now();
            s.errors = errors;
        }
        self.notify();
        self.progress("");
        self.commit();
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
    }

    async fn scan(&self, id: &str) {
        let Some((name, path)) =
            self.lock().folders.iter().find(|f| f.id == id).map(|f| (f.name.clone(), f.path.clone()))
        else {
            return;
        };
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
            let unique: HashSet<_> = s
                .folders
                .iter()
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
                .filter(|(id, modified)| s.vulns.get(**id).is_none_or(|v| v.modified.get(..19) != modified.get(..19)))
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
            let cves: HashSet<String> = s.vulns.values().filter_map(|v| v.cve().map(str::to_string)).collect();
            cves.into_iter().collect()
        };
        match intel::epss(&self.http, &cves).await {
            Ok(e) => self.lock().epss = e,
            Err(e) => errors.push(format!("Exploit predictions (EPSS) {e}")),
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
        let urgent: Vec<(String, String, String)> = board::packages(&s)
            .iter()
            .flat_map(|r| {
                r.advisories
                    .iter()
                    .filter(|a| a.tier == Tier::Act)
                    .map(|a| (format!("{}|{}", r.key, a.id), r.folder_id.clone(), format!("{}: {}", r.name, a.summary)))
            })
            .collect();
        let quiet: HashSet<String> = s.folders.iter().filter(|f| !f.baselined).map(|f| f.id.clone()).collect();
        let fresh: Vec<&(String, String, String)> =
            urgent.iter().filter(|(key, folder, _)| !s.notified.contains(key) && !quiet.contains(folder)).collect();
        if s.settings.notifications && !fresh.is_empty() {
            let title = match fresh.len() {
                1 => "New vulnerability needs action".to_string(),
                n => format!("{n} new vulnerabilities need action"),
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
        for f in s.folders.iter_mut().filter(|f| checked.contains(&f.id)) {
            f.baselined = true;
        }
    }

    /// (Re)starts file watching for the current set of folders.
    pub fn watch(self: Arc<Self>) {
        let folders: Vec<(String, PathBuf)> =
            self.lock().folders.iter().map(|f| (f.id.clone(), PathBuf::from(&f.path))).collect();
        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        let roots = folders.clone();
        let handler = move |event: notify::Result<notify::Event>| {
            let Ok(event) = event else { return };
            if event.kind.is_access() {
                return;
            }
            for path in &event.paths {
                let is_lock = path.file_name().and_then(|f| f.to_str()).is_some_and(|f| lockfiles::ecosystem(f).is_some());
                if !is_lock {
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
    keyring::v1::Entry::new(KEYCHAIN.0, KEYCHAIN.1).ok()?.get_password().ok().filter(|t| !t.is_empty())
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
