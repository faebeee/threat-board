//! GitHub: signing in, listing repositories, adding one to monitor, and keeping its mirror up to date.
use super::Engine;
use crate::app::store;
use crate::features::{board, github};
use crate::shared::model::*;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tauri::Runtime;

/// What to tell the user when GitHub stopped accepting the sign-in during a check.
const SIGNED_OUT: &str = "GitHub no longer accepts the sign-in. Connect GitHub again";

impl<R: Runtime> Engine<R> {
    /// Brings the mirror of a GitHub repository to the tip of its branch, when the branch moved.
    pub(super) async fn sync_remote(&self, id: &str, path: &str, remote: Remote) -> Result<(), String> {
        let token = self.github_token().unwrap_or_default();
        let exists = Path::new(path).join(".git").is_dir();
        let etag = if exists { remote.etag.clone() } else { String::new() };
        let moved = match github::head(&self.http, &token, &remote.repo, &remote.branch, &etag).await {
            Ok(m) => m,
            Err(github::Refusal::SignedOut) => {
                self.github_signed_out();
                return Err(format!("{SIGNED_OUT} in Settings, Projects"));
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
        store::write_secret(store::GITHUB_KEYCHAIN, &token)?;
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
        store::write_secret(store::GITHUB_KEYCHAIN, "")?;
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
                SIGNED_OUT.to_string()
            }
            github::Refusal::Other(m) => m,
        })
    }

    /// Starts monitoring a GitHub repository; its first fetch and scan continue in the background.
    pub async fn add_repo(self: Arc<Self>, input: &str, branch: Option<String>) -> Result<String, String> {
        let repo = github::repo_name(input).ok_or("Enter a repository as owner/name, or paste its GitHub link")?;
        let token = self.github_token().unwrap_or_default();
        let info = github::repo(&self.http, &token, &repo).await.map_err(|e| match e {
            github::Refusal::SignedOut => SIGNED_OUT.to_string(),
            github::Refusal::Other(m) if token.is_empty() => {
                format!("{m}. Connect GitHub to add private repositories")
            }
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
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;

    #[test]
    fn asks_for_a_sign_in_or_a_valid_name_before_going_online() {
        let (engine, _dir) = engine();
        let repos = tauri::async_runtime::block_on(engine.github_repos());
        assert_eq!(repos.unwrap_err(), "Connect GitHub first");
        let token = tauri::async_runtime::block_on(engine.github_set_token("  \n "));
        assert_eq!(token.unwrap_err(), "Paste a token first");
        let added = tauri::async_runtime::block_on(engine.clone().add_repo("not a repo", None));
        assert_eq!(added.unwrap_err(), "Enter a repository as owner/name, or paste its GitHub link");
    }

    #[test]
    fn cancels_device_sign_in() {
        let (engine, _dir) = engine();
        engine.status().github_device = Some(Default::default());
        engine.github_cancel_device();
        assert!(engine.status().github_device.is_none());
    }
}
