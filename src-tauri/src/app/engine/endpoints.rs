//! The user's own web addresses: adding and removing them, asking whether they are up on a fast schedule, and
//! looking at their setup once a day.
use super::Engine;
use crate::features::endpoints;
use crate::shared::model::now;
use tauri::{Emitter, Runtime};
use tauri_plugin_notification::NotificationExt;

impl<R: Runtime> Engine<R> {
    /// Watches an address and checks it right away.
    pub async fn add_endpoint(&self, input: endpoints::Input) -> Result<(), String> {
        let id = endpoints::add(&mut self.lock(), input)?;
        self.commit();
        self.check_endpoints(false).await;
        let found = endpoints::audit(&self.own_http, &id).await;
        endpoints::apply_audit(&mut self.lock(), &id, found, now());
        self.commit();
        Ok(())
    }

    /// Stops watching an address.
    pub fn remove_endpoint(&self, id: &str) {
        endpoints::remove(&mut self.lock(), id);
        self.commit();
    }

    /// Asks the addresses that are due whether they are up, all of them when the user asked, and tells the user
    /// when one went down or came back. Like the status pages, it does not wait for a running check.
    pub async fn check_endpoints(&self, manual: bool) {
        let jobs = endpoints::due(&self.lock(), now(), manual);
        if jobs.is_empty() {
            return;
        }
        let asks = jobs.into_iter().map(|e| async move { (endpoints::probe(&self.own_http, &e.url).await, e.id) });
        let answers = futures::future::join_all(asks).await;
        // When nothing at all answers, this computer is offline, and that is no outage of yours.
        let offline = answers.iter().all(|(a, _)| a.is_err()) && !self.online().await;
        if offline {
            return;
        }
        let notices: Vec<String> = {
            let mut s = self.lock();
            answers.into_iter().filter_map(|(answer, id)| endpoints::apply(&mut s, &id, answer, now())).collect()
        };
        for text in notices {
            let _ = self.app.notification().builder().title("Your endpoints").body(text).show();
        }
        let _ = self.app.emit("changed", ());
    }

    /// Whether this computer reaches the internet: any answer from GitHub, which the app asks anyway, will do.
    async fn online(&self) -> bool {
        self.http.head("https://api.github.com").send().await.is_ok()
    }

    /// Looks at the setup of the addresses that are due. Part of a full check, so that its findings are ranked and
    /// announced with the others.
    pub(super) async fn audit_endpoints(&self, manual: bool) {
        let jobs = endpoints::audits_due(&self.lock(), now(), manual);
        if jobs.is_empty() {
            return;
        }
        self.progress("Looking at your endpoints");
        for e in jobs {
            let found = endpoints::audit(&self.own_http, &e.url).await;
            endpoints::apply_audit(&mut self.lock(), &e.id, found, now());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::engine;
    use crate::features::endpoints::Input;
    use crate::shared::model::{Folder, now};
    use std::io::{Read, Write};
    use tauri::async_runtime::block_on;

    /// Answers every request on this computer with 200 and an empty page.
    fn server() -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for mut s in listener.incoming().flatten() {
                let _ = s.read(&mut [0; 2048]);
                let _ = s.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
            }
        });
        url
    }

    #[test]
    fn watches_an_address_and_lets_go_of_it() {
        let (engine, _dir) = engine();
        engine.lock().folders.push(Folder { id: "f".into(), ..Default::default() });
        let url = server();
        assert!(block_on(engine.add_endpoint(Input { url: url.clone(), folder_id: "f".into(), ..Default::default() })).is_err());
        block_on(engine.add_endpoint(Input { url: url.clone(), folder_id: "f".into(), own: true, ..Default::default() })).unwrap();
        {
            let s = engine.lock();
            assert_eq!((s.endpoints[0].status.as_str(), s.endpoints[0].issues.len()), ("ok", 0));
            assert!(s.endpoints[0].audited >= now() - 60);
        }
        block_on(engine.audit_endpoints(true));
        let snapshot = serde_json::to_value(engine.snapshot()).unwrap();
        assert_eq!(snapshot["endpoints"][0]["name"], "127.0.0.1");
        engine.remove_endpoint(&url);
        assert!(engine.lock().endpoints.is_empty());
        block_on(engine.check_endpoints(true));
    }
}
