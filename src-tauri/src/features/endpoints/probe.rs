//! Asks one address and measures the answer.
use super::certificate;
use crate::shared::http::{Res, explain};
use reqwest::header::HeaderMap;
use reqwest::{Client, redirect};
use std::error::Error;
use std::time::{Duration, Instant};

/// How much of a page is read, in bytes.
const MAX_BODY: usize = 512 * 1024;

/// What an address answered.
#[derive(Debug, Clone, Default)]
pub struct Answer {
    pub status: u16,
    pub headers: HeaderMap,
    /// The first part of the page.
    pub body: String,
    pub millis: u64,
    /// When the certificate ends; 0 when there is none or it can't be read.
    pub cert_expires: i64,
}

impl Answer {
    /// The value of a header, empty when it is missing.
    pub fn header(&self, name: &str) -> &str {
        self.headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or_default()
    }
}

/// The client for the user's own addresses. It follows redirects only on the same host, so that nobody else's
/// server is asked, and keeps the certificate.
pub fn client() -> Client {
    let same_host = redirect::Policy::custom(|a| {
        let same = a.previous().last().is_some_and(|p| p.host_str() == a.url().host_str());
        if same && a.previous().len() < 5 { a.follow() } else { a.stop() }
    });
    Client::builder()
        .user_agent(concat!("ThreatBoard/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(20))
        .connect_timeout(Duration::from_secs(10))
        .redirect(same_host)
        .tls_info(true)
        .build()
        .expect("HTTP client")
}

/// Words a failure, naming a bad certificate, which is the most common one to go unnoticed.
fn reason(e: reqwest::Error) -> String {
    let mut cause: Option<&dyn Error> = Some(&e);
    while let Some(c) = cause {
        let text = c.to_string().to_lowercase();
        if text.contains("certificate") {
            return if text.contains("expired") { "has an expired certificate".into() } else { "has a certificate that is not trusted".into() };
        }
        if text.contains("dns error") || text.contains("failed to lookup") {
            return "could not be found: its name does not resolve".into();
        }
        cause = c.source();
    }
    explain(e)
}

/// Sends a request and reads the start of the answer. Any status is an answer.
pub async fn send(req: reqwest::RequestBuilder) -> Res<Answer> {
    let start = Instant::now();
    let mut r = req.send().await.map_err(reason)?;
    let millis = start.elapsed().as_millis() as u64;
    let tls = r.extensions().get::<reqwest::tls::TlsInfo>();
    let cert_expires = tls.and_then(|t| t.peer_certificate()).and_then(certificate::expires).unwrap_or(0);
    let (status, headers) = (r.status().as_u16(), r.headers().clone());
    let mut body = vec![];
    while body.len() < MAX_BODY {
        match r.chunk().await.map_err(reason)? {
            Some(c) => body.extend_from_slice(&c),
            None => break,
        }
    }
    body.truncate(MAX_BODY);
    Ok(Answer { status, headers, body: String::from_utf8_lossy(&body).into_owned(), millis, cert_expires })
}

/// Asks an address once.
pub async fn probe(c: &Client, url: &str) -> Res<Answer> {
    send(c.get(url)).await
}

#[cfg(test)]
pub mod server {
    //! A small web server on this computer for tests.
    use std::io::{Read, Write};

    /// Serves `answer(path)` as whole HTTP responses until the test ends, and returns its address.
    pub fn start(answer: fn(&str) -> String) -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut buf = [0; 4096];
                let n = stream.read(&mut buf).unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..n]).into_owned();
                let _ = stream.write_all(answer(request.split_whitespace().nth(1).unwrap_or("/")).as_bytes());
            }
        });
        address
    }

    /// A whole response with extra header lines.
    pub fn response(status: &str, headers: &str, body: &str) -> String {
        format!("HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {}\r\n{headers}\r\n{body}", body.len())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::async_runtime::block_on;

    #[test]
    fn reads_any_status_and_stays_on_the_host() {
        let url = server::start(|path| match path {
            "/away" => server::response("302 Found", "Location: http://elsewhere.invalid/\r\n", ""),
            "/here" => server::response("302 Found", "Location: /\r\n", ""),
            _ => server::response("503 Down", "X-A: b\r\n", "busy"),
        });
        let c = client();
        let a = block_on(probe(&c, &format!("{url}/here"))).unwrap();
        assert_eq!((a.status, a.body.as_str(), a.header("x-a"), a.header("x-z"), a.cert_expires), (503, "busy", "b", "", 0));
        assert_eq!(block_on(probe(&c, &format!("{url}/away"))).unwrap().status, 302, "another host is not asked");
        assert_eq!(block_on(probe(&c, "http://127.0.0.1:9/")).unwrap_err(), "could not connect");
    }

    /// Needs the network.
    #[test]
    #[ignore]
    fn live_reads_a_certificate() {
        let a = block_on(probe(&client(), "https://example.com")).unwrap();
        assert!(a.status == 200 && a.cert_expires > crate::shared::model::now());
        assert_eq!(block_on(probe(&client(), "https://expired.badssl.com")).unwrap_err(), "has an expired certificate");
    }
}
