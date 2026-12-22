//! The HTTP client every outbound request goes through, and how its failures are worded.
use reqwest::Client;
use serde_json::Value;
use std::time::Duration;

/// A result whose error is a sentence for the user.
pub type Res<T> = Result<T, String>;

/// The app's HTTP client: it names the app and gives up on slow servers.
pub fn client() -> Client {
    Client::builder()
        .user_agent(concat!("SituationBoard/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(45))
        .connect_timeout(Duration::from_secs(10))
        .build()
        .expect("HTTP client")
}

/// Words a failed request as the end of a sentence that starts with the service's name.
pub fn explain(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "timed out".into()
    } else if e.is_connect() {
        "could not connect".into()
    } else if let Some(s) = e.status() {
        format!("answered with status {}", s.as_u16())
    } else {
        "sent an unreadable response".into()
    }
}

/// Sends a request and reads its JSON answer. A status other than success is an error.
pub async fn get_json(req: reqwest::RequestBuilder) -> Res<Value> {
    req.send().await.and_then(|r| r.error_for_status()).map_err(explain)?.json().await.map_err(explain)
}

/// Sends a request and reads its answer as text, such as a web page. A status other than success is an error.
pub async fn get_text(req: reqwest::RequestBuilder) -> Res<String> {
    req.send().await.and_then(|r| r.error_for_status()).map_err(explain)?.text().await.map_err(explain)
}

/// Like `get_json`, but tries once more after a short pause, because a run can involve hundreds of small requests.
pub async fn get_json_retry(c: &Client, url: &str) -> Res<Value> {
    match get_json(c.get(url)).await {
        Ok(v) => Ok(v),
        Err(_) => {
            tokio::time::sleep(Duration::from_millis(800)).await;
            get_json(c.get(url)).await
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_a_refused_connection() {
        // Port 9 on this computer: nothing listens there, so the request fails without leaving the machine.
        let c = client();
        let r = tauri::async_runtime::block_on(get_json(c.get("http://127.0.0.1:9/")));
        assert_eq!(r.unwrap_err(), "could not connect");
        let r = tauri::async_runtime::block_on(get_text(c.get("http://127.0.0.1:9/")));
        assert_eq!(r.unwrap_err(), "could not connect");
        let r = tauri::async_runtime::block_on(get_json_retry(&c, "http://127.0.0.1:9/"));
        assert_eq!(r.unwrap_err(), "could not connect");
    }
}
