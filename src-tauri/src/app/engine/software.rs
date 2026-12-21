//! Software you use: tracking a product, with its vendor feed and its lookups right away, changing its version,
//! and letting it or a suggestion go.
use super::Engine;
use crate::features::{intel, software};
use crate::shared::model::*;
use tauri::Runtime;

impl<R: Runtime> Engine<R> {
    /// Starts tracking a product. Its vendor feed is read and its version looked up at once, so the board shows
    /// what concerns it without waiting for the next check. Returns its id.
    pub async fn track_software(&self, input: software::TrackInput) -> Result<String, String> {
        let (id, source) = software::track(&mut self.lock(), input, now())?;
        self.commit();
        if let Some(src) = source {
            self.progress(&format!("Reading {}", src.name));
            let read = intel::fetch_rss(&self.http, &src).await.map(|items| (items, None));
            let mut s = self.lock();
            intel::apply_fetched(&mut s, vec![(src.id.clone(), read)], now());
            intel::group(&mut s.news);
        }
        self.look_up_software().await;
        Ok(id)
    }

    /// Sets the version of a tracked product, empty for the one found on this computer, and where it is used.
    pub async fn update_software(&self, id: &str, version: &str, scope: &str) -> Result<(), String> {
        software::update(&mut self.lock(), id, version, scope)?;
        self.commit();
        self.look_up_software().await;
        Ok(())
    }

    /// Stops tracking a product, with the news source that was added for it.
    pub fn untrack_software(&self, id: &str) {
        software::untrack(&mut self.lock(), id);
        self.commit();
    }

    /// Stops suggesting a product the app found.
    pub fn ignore_software(&self, id: &str) {
        software::ignore(&mut self.lock(), id);
        self.commit();
    }

    /// Loads support dates and vulnerabilities of tracked software that has none yet, and shows the result.
    async fn look_up_software(&self) {
        let mut errors = vec![];
        self.support_dates(&mut errors).await;
        self.software_lookups(&mut errors).await;
        self.progress("");
        {
            let mut s = self.lock();
            for e in errors {
                if !s.errors.contains(&e) {
                    s.errors.push(e);
                }
            }
        }
        self.notify();
        self.commit();
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;
    use crate::features::software::TrackInput;
    use crate::shared::model::now;

    #[test]
    fn tracks_changes_and_lets_go_of_software_without_the_network() {
        let (engine, _dir) = engine();
        // Support dates were loaded today, and an own product is in no database, so nothing is asked.
        engine.lock().last_cycles = now();
        let input = TrackInput { name: "Acme VPN".into(), scope: "infrastructure".into(), ..Default::default() };
        let id = tauri::async_runtime::block_on(engine.track_software(input)).unwrap();
        assert_eq!(id, "custom:acme-vpn");
        tauri::async_runtime::block_on(engine.update_software(&id, "2.1", "computer")).unwrap();
        {
            let s = engine.lock();
            assert_eq!((s.products[0].version.as_str(), s.products[0].scope.as_str()), ("2.1", "computer"));
        }
        engine.untrack_software(&id);
        engine.ignore_software("docker");
        let s = engine.lock();
        assert!(s.products.is_empty() && s.ignored_products.contains("docker"));
    }
}
