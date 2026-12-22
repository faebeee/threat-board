//! Status pages of services: adding and removing them, and reading them on their own, faster schedule.
use super::Engine;
use crate::features::services;
use crate::shared::model::now;
use tauri::{Emitter, Runtime};

impl<R: Runtime> Engine<R> {
    /// Watches a service, named as in the catalog or by the address of its status page, with its state right now.
    pub async fn add_service(&self, input: &str) -> Result<(), String> {
        let (name, page) = services::interpret(input)?;
        let service = services::discover(&self.http, name, &page, now()).await?;
        services::add(&mut self.lock(), service)?;
        self.commit();
        Ok(())
    }

    /// Stops watching a service.
    pub fn remove_service(&self, id: &str) {
        services::remove(&mut self.lock(), id);
        self.commit();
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
    use crate::shared::model::Service;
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
    fn refuses_input_that_is_no_status_page() {
        let (engine, _dir) = engine();
        assert!(block_on(engine.add_service("nothing like it")).is_err());
        assert!(block_on(engine.add_service("http://status.acme.test")).is_err());
        assert!(engine.lock().services.is_empty());
    }
}
