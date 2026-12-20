//! News: reading the sources in a check, adding a source, and keeping the X token.
use super::Engine;
use crate::app::store;
use crate::features::intel;
use crate::shared::http::Res;
use crate::shared::model::*;
use crate::shared::text::plural;
use tauri::Runtime;

impl<R: Runtime> Engine<R> {
    /// Reads every enabled source. X searches are read when `intel::x_due` says so.
    pub(super) async fn news(&self, manual: bool, errors: &mut Vec<String>) {
        self.progress("Reading news sources");
        let token = self.x_token();
        let (sources, include_x) = {
            let s = self.lock();
            (s.sources.clone(), intel::x_due(&s, now(), manual))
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
        let failed = intel::apply_fetched(&mut s, results, now());
        if failed > 0 {
            errors.push(format!("{} could not be read. See Sources", plural(failed, "news source", "news sources")));
        }
    }

    async fn fetch(&self, source: &Source, token: Option<&str>) -> Res<(Vec<NewsItem>, Option<String>)> {
        if source.kind == "x" {
            let token = token.ok_or("Needs an X API token")?;
            intel::fetch_x(&self.http, source, token).await
        } else {
            intel::fetch_rss(&self.http, source).await.map(|i| (i, None))
        }
    }

    /// Adds a news source from a link or an X search, with what it has right now.
    pub async fn add_source(&self, input: &str) -> Result<(), String> {
        let (source, items) = match intel::interpret(input)? {
            intel::Input::Web(url) => intel::discover(&self.http, &url).await?,
            intel::Input::X { name, query } => {
                let mut source = intel::new_source("x", &name, &query);
                let mut items = vec![];
                if self.x_token().is_none() {
                    *self.x_token.lock().unwrap_or_else(|p| p.into_inner()) = store::read_secret(store::X_KEYCHAIN);
                }
                if let Some(token) = self.x_token() {
                    let (posts, newest) = intel::fetch_x(&self.http, &source, &token).await?;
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
            intel::merge_news(&mut s, items, now());
            intel::group(&mut s.news);
        }
        self.commit();
        Ok(())
    }

    /// Removes a source and its news.
    pub fn remove_source(&self, id: &str) {
        {
            let mut s = self.lock();
            s.sources.retain(|x| x.id != id);
            s.news.retain(|n| n.source_id != id);
        }
        self.commit();
    }

    /// Turns a source on or off.
    pub fn toggle_source(&self, id: &str, enabled: bool) {
        if let Some(s) = self.lock().sources.iter_mut().find(|x| x.id == id) {
            s.enabled = enabled;
        }
        self.commit();
    }

    /// Keeps the X API token in the keychain and reads X right away. An empty token removes the stored one.
    pub async fn set_x_token(&self, token: &str) -> Result<(), String> {
        let token = token.trim().trim_start_matches("Bearer ").to_string();
        store::write_secret(store::X_KEYCHAIN, &token)?;
        *self.x_token.lock().unwrap_or_else(|p| p.into_inner()) = Some(token).filter(|t| !t.is_empty());
        let mut errors = vec![];
        if self.x_token().is_some() {
            let _job = self.job.lock().await;
            self.news(true, &mut errors).await;
            self.progress("");
        }
        self.commit();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;

    #[test]
    fn removes_and_toggles_sources() {
        let (engine, _dir) = engine();
        let id = engine.lock().sources[0].id.clone();
        engine.toggle_source(&id, false);
        assert!(!engine.lock().sources[0].enabled);
        let before = engine.lock().sources.len();
        engine.remove_source(&id);
        assert_eq!(engine.lock().sources.len(), before - 1);
    }

    #[test]
    fn refuses_input_that_is_no_source() {
        let (engine, _dir) = engine();
        let r = tauri::async_runtime::block_on(engine.add_source("   "));
        assert!(r.is_err());
    }
}
