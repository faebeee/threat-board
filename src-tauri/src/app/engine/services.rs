//! Status pages of services: adding and removing them, and reading them on their own, faster schedule.
use super::Engine;
use crate::features::services;
use crate::shared::model::now;
use tauri::{Emitter, Runtime};

impl<R: Runtime> Engine<R> {
    /// Watches a service, named as in the catalog or by the address of its status page, with its state right now.
    /// With a project it is connected to that one; a service that is watched already only gets the connection.
    pub async fn add_service(&self, input: &str, folder_id: Option<&str>) -> Result<(), String> {
        let (name, page) = services::interpret(input)?;
        let folder = folder_id.filter(|id| self.lock().folders.iter().any(|f| f.id == *id)).unwrap_or_default();
        if services::connect(&mut self.lock(), &page, folder) {
            self.commit();
            return Ok(());
        }
        let mut service = services::discover(&self.http, name, &page, now()).await?;
        service.folder_ids = Some(folder.to_string()).filter(|f| !f.is_empty()).into_iter().collect();
        services::add(&mut self.lock(), service)?;
        self.commit();
        Ok(())
    }

    /// Stops watching a service.
    pub fn remove_service(&self, id: &str) {
        services::remove(&mut self.lock(), id);
        self.commit();
    }

    /// Sets which projects rely on a service.
    pub fn set_service_projects(&self, id: &str, folder_ids: &[String]) -> Result<(), String> {
        services::set_projects(&mut self.lock(), id, folder_ids)?;
        self.commit();
        Ok(())
    }

    /// Reads the status pages that are due, all of them when the user asked. It needs no turn in the job queue, so
    /// a long check does not hold up news of an outage.
    pub async fn check_services(&self, manual: bool) {
        let jobs = services::due(&self.lock(), now(), manual);
        if jobs.is_empty() {
            return;
        }
        let reads = jobs.into_iter().map(|(id, url, feed)| async move { (id, services::read(&self.http, &url, &feed).await) });
        let answers = futures::future::join_all(reads).await;
        {
            let mut s = self.lock();
            for (id, answer) in answers {
                services::apply(&mut s, &id, answer, now());
            }
        }
        // Not saved: the next save takes it along, and after a restart the pages are read again anyway.
        let _ = self.app.emit("changed", ());
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;
    use crate::shared::model::{Folder, Service};
    use tauri::async_runtime::block_on;

    #[test]
    fn marks_a_page_that_cannot_be_read_and_lets_go_of_it() {
        let (engine, _dir) = engine();
        // Port 9 on this computer: nothing listens there, so the request fails without leaving the machine.
        engine.lock().services.push(Service { id: "p".into(), url: "http://127.0.0.1:9".into(), status: "ok".into(), ..Default::default() });
        block_on(engine.check_services(false));
        let snapshot = serde_json::to_value(engine.snapshot()).unwrap();
        assert_eq!(snapshot["services"]["watched"][0]["error"], "could not connect");
        engine.remove_service("p");
        assert!(engine.lock().services.is_empty());
        block_on(engine.check_services(true));
    }

    #[test]
    fn connects_a_watched_service_without_reading_its_page_again() {
        let (engine, _dir) = engine();
        engine.lock().folders.push(Folder { id: "f".into(), ..Default::default() });
        engine.lock().services.push(Service { id: "p".into(), url: "https://www.githubstatus.com".into(), ..Default::default() });
        block_on(engine.add_service("GitHub", Some("f"))).unwrap();
        assert_eq!(engine.lock().services[0].folder_ids, ["f"]);
        engine.set_service_projects("p", &[]).unwrap();
        assert!(engine.lock().services[0].folder_ids.is_empty());
    }

    #[test]
    fn refuses_input_that_is_no_status_page() {
        let (engine, _dir) = engine();
        assert!(block_on(engine.add_service("nothing like it", None)).is_err());
        assert!(block_on(engine.add_service("http://status.acme.test", None)).is_err());
        assert!(engine.lock().services.is_empty());
    }
}
