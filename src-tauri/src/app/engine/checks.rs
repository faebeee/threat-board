//! The checks: scanning folders and this computer, matching packages against the vulnerability databases, and
//! the lookups that follow (exploit predictions, release dates, package health, support dates, extensions,
//! lockfile history, removed malware, Opengrep and Trivy).
use super::Engine;
use crate::features::{code, containers, eol, github, health, history, intel, machine, maintainers, packages, reach, releases, risks, secrets, software};
use crate::shared::model::*;
use crate::shared::text::plural;
use std::path::Path;
use tauri::Runtime;

impl<R: Runtime> Engine<R> {
    /// Full check: rescans every folder and pulls every source. X is billed per post, so background runs only
    /// include it at its own, slower interval.
    pub async fn refresh(&self, manual: bool) {
        let _job = self.job.lock().await;
        let ids: Vec<String> = self.lock().folders.iter().map(|f| f.id.clone()).collect();
        for id in &ids {
            self.scan(id).await;
        }
        self.scan_machine().await;
        let mut errors = vec![];

        self.progress("Loading new advisories");
        let (kev, reviewed, malware) =
            tokio::join!(packages::kev(&self.http), packages::advisories(&self.http, "reviewed"), packages::advisories(&self.http, "malware"));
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
            intel::merge_advisories(&mut s, fresh, chrono::Utc::now().date_naive());
        }

        self.check(&mut errors).await;
        self.software_lookups(&mut errors).await;
        self.listings(&mut errors).await;
        self.support_dates(&mut errors).await;
        self.repo_settings(manual).await;
        self.audit_endpoints(manual).await;
        self.news(manual, &mut errors).await;
        // Asks the login shell for its PATH the first time, so keep it off the async threads.
        let trivy = tauri::async_runtime::spawn_blocking(containers::has_trivy).await.unwrap_or(false);
        let opengrep = tauri::async_runtime::spawn_blocking(code::has_opengrep).await.unwrap_or(false);
        {
            let mut status = self.status();
            status.has_trivy = trivy;
            status.has_opengrep = opengrep;
        }
        {
            let mut s = self.lock();
            s.last_check = now();
            s.errors = errors;
        }
        self.notify();
        self.progress("");
        self.commit();
        if self.histories(&ids).await | self.past_malware().await | self.past_secrets(&ids).await {
            self.notify();
            self.commit();
        }
        if opengrep && self.code_scans(manual).await {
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
        let ids = [id.to_string()];
        if self.histories(&ids).await | self.past_malware().await | self.past_secrets(&ids).await {
            self.notify();
            self.commit();
        }
        self.progress("");
    }

    /// Scans one folder, after bringing a GitHub mirror up to date. A failed scan keeps the previous result: an
    /// unmounted drive should not look like a clean bill of health.
    async fn scan(&self, id: &str) {
        let Some((name, path, remote)) = self.lock().folders.iter().find(|f| f.id == id).map(|f| (f.name.clone(), f.path.clone(), f.remote.clone())) else {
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
        let result = tauri::async_runtime::spawn_blocking(move || risks::scan_folder(Path::new(&path)))
            .await
            .unwrap_or_else(|_| Err("The scan stopped unexpectedly".into()));
        if let Some(f) = self.lock().folders.iter_mut().find(|f| f.id == id) {
            f.last_scan = now();
            match result {
                Ok(scan) => {
                    f.scan = scan;
                    f.error = None;
                }
                Err(e) => f.error = Some(e),
            }
        }
    }

    /// Checks the tools, extensions and stored credentials of this computer, and looks for the apps and tools of the
    /// software catalog, when the user allowed it.
    async fn scan_machine(&self) {
        if !self.lock().settings.machine {
            return;
        }
        let Some(home) = machine::home() else { return };
        self.progress("Checking this computer");
        let at = home.clone();
        if let Ok(found) = tauri::async_runtime::spawn_blocking(move || machine::scan(&at)).await {
            let mut s = self.lock();
            let baselined = s.machine.baselined;
            s.machine = Machine { baselined, ..found };
        }
        self.progress("Looking for the software you use");
        let found = software::detect_computer(Some(&home)).await;
        self.lock().found = found;
    }

    /// Asks OSV, and NVD when allowed, which vulnerabilities affect the versions of the tracked software.
    pub(super) async fn software_lookups(&self, errors: &mut Vec<String>) {
        let jobs = software::due(&mut self.lock(), now());
        if jobs.is_empty() {
            return;
        }
        self.progress(&format!("Checking {} for vulnerabilities", plural(jobs.len(), "tracked product", "tracked products")));
        let results = software::lookup(&self.http, jobs, now()).await;
        let mut s = self.lock();
        for (id, mut check) in results {
            let key = software::check_key(&id, &check.version);
            if let Some(e) = &check.error {
                errors.push(format!("{} could not be checked: {e}", s.products.iter().find(|p| p.id == id).map_or(id.as_str(), |p| p.name.as_str())));
                // Keep the earlier answer for the same version, marked with the error.
                if let Some(old) = s.product_checks.get(&key) {
                    check = ProductCheck { error: check.error.clone(), ..old.clone() };
                }
            }
            s.product_checks.insert(key, check);
        }
    }

    /// Matches all installed packages against OSV, loads details for anything new, then runs the lookups that
    /// depend on the matches.
    async fn check(&self, errors: &mut Vec<String>) {
        let installed = packages::installed(&self.lock());
        if installed.is_empty() {
            return;
        }
        self.progress(&format!("Checking {} packages", installed.len()));
        let matches = match packages::osv_match(&self.http, &installed).await {
            Ok(m) => m,
            Err(e) => {
                errors.push(format!("The vulnerability database (OSV) {e}, so results may be out of date"));
                return;
            }
        };
        let stale = packages::stale(&self.lock(), &matches);
        if !stale.is_empty() {
            self.progress(&format!("Loading {} advisories", stale.len()));
        }
        let (details, failed) = packages::osv_details(&self.http, stale).await;
        if failed > 0 {
            errors.push(format!("{failed} advisories could not be loaded. Check again to retry"));
        }
        let cves = packages::apply_matches(&mut self.lock(), matches, details);
        match packages::epss(&self.http, &cves).await {
            Ok(e) => self.lock().epss = e,
            Err(e) => errors.push(format!("Exploit predictions (EPSS) {e}")),
        }
        self.reach().await;
        self.release_dates(&installed).await;
        self.package_health().await;
        self.publishers().await;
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

    /// Release dates never change, so each version is looked up once. Failures are tried again next time.
    async fn release_dates(&self, installed: &[releases::Package]) {
        let wanted = releases::due(&mut self.lock(), installed);
        if wanted.is_empty() {
            return;
        }
        self.progress(&format!("Looking up {} release dates", wanted.len()));
        let (dates, _) = releases::lookup(&self.http, wanted).await;
        self.lock().releases.extend(dates);
    }

    /// What deps.dev knows about direct dependencies and vulnerable packages, at most once a week each.
    async fn package_health(&self) {
        let wanted = health::due(&mut self.lock(), now());
        if wanted.is_empty() {
            return;
        }
        self.progress(&format!("Checking the health of {} packages", wanted.len()));
        let found = health::lookup(&self.http, wanted, now()).await;
        self.lock().health.extend(found);
    }

    /// Who published installed npm versions and the versions before them. Each version is looked up once.
    async fn publishers(&self) {
        let wanted = maintainers::due(&mut self.lock());
        if wanted.is_empty() {
            return;
        }
        self.progress(&format!("Checking who published {} package versions", wanted.len()));
        let found = maintainers::lookup(&self.http, wanted).await;
        self.lock().publishers.extend(found);
    }

    /// Support dates change rarely, so once a day is enough, unless tracked software has none yet.
    pub(super) async fn support_dates(&self, errors: &mut Vec<String>) {
        let extra = {
            let s = self.lock();
            let extra = software::eol_products(&s);
            if now() - s.last_cycles < 86_400 && extra.iter().all(|p| s.cycles.contains_key(*p)) {
                return;
            }
            extra
        };
        self.progress("Loading support dates");
        let (cycles, failed) = eol::cycles(&self.http, &extra).await;
        let mut s = self.lock();
        s.cycles.extend(cycles);
        if failed == 0 {
            s.last_cycles = now();
        } else {
            errors.push(format!("{failed} support dates from endoflife.date could not be loaded"));
        }
    }

    /// Asks the marketplaces about installed extensions, when the user allowed it. Answers are kept a week.
    async fn listings(&self, errors: &mut Vec<String>) {
        let wanted = machine::listings_due(&self.lock(), now());
        if wanted.is_empty() {
            return;
        }
        self.progress("Looking up editor extensions");
        let (found, failed) = machine::lookup_listings(&self.http, wanted).await;
        self.lock().listings.extend(found);
        if failed > 0 {
            errors.push(format!("{failed} editor extensions could not be looked up. Check again to retry"));
        }
    }

    /// Reads the lockfile history of folders whose HEAD or lockfiles changed. True if any changed.
    async fn histories(&self, ids: &[String]) -> bool {
        let mut changed = false;
        for id in ids {
            let found = {
                let s = self.lock();
                s.folders
                    .iter()
                    .find(|f| &f.id == id)
                    .map(|f| (f.name.clone(), f.path.clone(), f.scan.lockfiles.clone(), s.history.get(id).cloned(), f.remote.is_some()))
            };
            let Some((name, path, locks, previous, remote)) = found else {
                continue;
            };
            if locks.is_empty() {
                continue;
            }
            // A mirror has no old file contents yet; they are fetched in one go before they are read.
            let token = self.github_token().unwrap_or_default();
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

    /// Looks for secrets in commits that were not read yet, in local folders: mirrors hold no old files. True if
    /// anything changed.
    async fn past_secrets(&self, ids: &[String]) -> bool {
        let mut changed = false;
        for id in ids {
            let found = {
                let s = self.lock();
                let wanted = |f: &&Folder| &f.id == id && f.remote.is_none() && s.checks(f, Check::SecretHistory);
                s.folders.iter().find(wanted).map(|f| (f.name.clone(), f.path.clone(), s.past_secrets.get(id).cloned()))
            };
            let Some((name, path, previous)) = found else { continue };
            self.progress(&format!("Looking for secrets in the git history of {name}"));
            let read = tauri::async_runtime::spawn_blocking(move || secrets::refresh_past(Path::new(&path), previous.as_ref())).await;
            if let Some(p) = read.ok().flatten() {
                self.lock().past_secrets.insert(id.clone(), p);
                changed = true;
            }
        }
        changed
    }

    /// Reads the settings of the projects' GitHub repositories, once a day, when the user turned it on.
    async fn repo_settings(&self, manual: bool) {
        let jobs = github::settings_due(&mut self.lock(), now(), manual);
        let Some(token) = self.github_token().filter(|_| !jobs.is_empty()) else { return };
        self.progress("Checking repository settings on GitHub");
        for (id, repo) in jobs {
            let mut read = github::settings(&self.http, &token, &repo, now()).await;
            let mut s = self.lock();
            // Without an answer the earlier findings stay, marked with the error.
            if let (Some(_), Some(old)) = (&read.error, s.repo_settings.get(&id).filter(|o| o.repo == repo)) {
                read = RepoSettings { error: read.error, checked: read.checked, ..old.clone() };
            }
            s.repo_settings.insert(id, read);
        }
    }

    /// Asks OSV whether versions that left a lockfile in the last 90 days were reported as malicious. True if the
    /// answer changed.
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
        let matches = match packages::osv_match(&self.http, &gone).await {
            Ok(m) => m,
            Err(e) => {
                self.lock().errors.push(format!("The check of removed versions (OSV) {e}"));
                return false;
            }
        };
        let found = history::malicious_only(matches);
        let missing = history::missing_reports(&self.lock(), &found);
        let (details, _) = packages::osv_details(&self.http, missing).await;
        history::apply_past(&mut self.lock(), found, details)
    }

    /// Runs Opengrep on the folders that are due. True if any result changed.
    async fn code_scans(&self, manual: bool) -> bool {
        let due = code::due(&mut self.lock(), now(), manual);
        if due.is_empty() {
            return false;
        }
        self.progress("Getting the Opengrep rules");
        let rules = match code::ensure_rules(&self.http, &self.data_dir(), now()).await {
            Ok(r) => r,
            Err(e) => {
                self.lock().errors.push(e);
                return true;
            }
        };
        for (id, name, path) in due {
            self.progress(&format!("Checking the code of {name} with Opengrep"));
            let result = code::opengrep(Path::new(&path), &rules).await;
            let mut s = self.lock();
            if !s.folders.iter().any(|f| f.id == id) {
                continue;
            }
            let scan = match result {
                Ok(scan) => CodeScan { checked: now(), ..scan },
                Err(e) => {
                    s.errors.push(format!("Opengrep could not check {name}: {e}"));
                    CodeScan { checked: now(), error: Some(e), ..Default::default() }
                }
            };
            s.code_scans.insert(id, scan);
        }
        true
    }

    /// Runs Trivy on one image a project uses. Scans run one after the other, as each downloads a lot.
    pub async fn scan_image(&self, image: &str) -> Result<(), String> {
        if !self.lock().folders.iter().any(|f| f.scan.threats.images.iter().any(|i| i.image == image)) {
            return Err("This image is not used in your projects".into());
        }
        self.lock().image_scans.entry(image.into()).or_default().running = true;
        self.commit();
        let _job = self.image_job.lock().await;
        let result = containers::scan(image).await;
        {
            let mut s = self.lock();
            let used: std::collections::HashSet<String> = s.folders.iter().flat_map(|f| &f.scan.threats.images).map(|i| i.image.clone()).collect();
            s.image_scans.insert(image.into(), result);
            s.image_scans.retain(|k, _| used.contains(k));
        }
        self.commit();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;

    #[test]
    fn scans_a_folder_without_the_network() {
        let (engine, dir) = engine();
        let project = dir.path().join("shop");
        std::fs::create_dir_all(project.join(".github/workflows")).unwrap();
        std::fs::write(project.join(".github/workflows/ci.yml"), "- uses: actions/checkout@v4\n").unwrap();
        let path = project.to_string_lossy().into_owned();
        engine.lock().folders.push(crate::shared::model::Folder { id: path.clone(), name: "shop".into(), path: path.clone(), ..Default::default() });
        tauri::async_runtime::block_on(engine.scan(&path));
        let s = engine.lock();
        assert!(s.folders[0].last_scan > 0 && s.folders[0].error.is_none());
        assert_eq!(s.folders[0].scan.packages[0].name, "actions/checkout");
    }

    #[test]
    fn refuses_to_scan_an_image_no_project_uses() {
        let (engine, _dir) = engine();
        let r = tauri::async_runtime::block_on(engine.scan_image("node:20"));
        assert_eq!(r.unwrap_err(), "This image is not used in your projects");
    }
}
