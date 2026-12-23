//! Software the projects use: tracking a product in a project, with its vendor feed and its lookups right away,
//! changing its version, connecting software without a project, and letting it or a suggestion go.
use super::Engine;
use crate::features::{intel, software};
use crate::shared::model::*;
use tauri::Runtime;

impl<R: Runtime> Engine<R> {
    /// Starts tracking a product in a project. Its vendor feed is read and its version looked up at once, so the board shows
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

    /// Sets the version a project uses of a tracked product, empty for the one found on this computer.
    pub async fn update_software(&self, folder_id: &str, id: &str, version: &str) -> Result<(), String> {
        software::update(&mut self.lock(), folder_id, id, version)?;
        self.commit();
        self.look_up_software().await;
        Ok(())
    }

    /// Stops tracking a product in a project, with the news source added for it when no other project needs it.
    pub fn untrack_software(&self, folder_id: &str, id: &str) {
        software::untrack(&mut self.lock(), folder_id, id);
        self.commit();
    }

    /// Moves software without a project into the given ones.
    pub fn connect_software(&self, id: &str, folder_ids: &[String]) -> Result<(), String> {
        software::connect(&mut self.lock(), id, folder_ids)?;
        self.commit();
        Ok(())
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
    use crate::shared::model::{Folder, Product, now};

    #[test]
    fn tracks_changes_and_lets_go_of_software_without_the_network() {
        let (engine, _dir) = engine();
        // Support dates were loaded today, and an own product is in no database, so nothing is asked.
        engine.lock().last_cycles = now();
        engine.lock().folders.push(Folder { id: "/w/shop".into(), ..Default::default() });
        let input = TrackInput { name: "Acme VPN".into(), folder_id: "/w/shop".into(), ..Default::default() };
        let id = tauri::async_runtime::block_on(engine.track_software(input)).unwrap();
        assert_eq!(id, "custom:acme-vpn");
        tauri::async_runtime::block_on(engine.update_software("/w/shop", &id, "2.1")).unwrap();
        assert_eq!(engine.lock().products[0].version, "2.1");
        engine.lock().products.push(Product { id: "okta".into(), ..Default::default() });
        engine.connect_software("okta", &["/w/shop".into()]).unwrap();
        engine.untrack_software("/w/shop", "okta");
        engine.untrack_software("/w/shop", &id);
        engine.ignore_software("docker");
        let s = engine.lock();
        assert!(s.products.is_empty() && s.ignored_products.contains("docker"));
    }
}
