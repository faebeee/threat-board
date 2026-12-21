//! Recognises what news items say about the projects: CVEs found in them and names of packages they install.
use crate::features::packages::PackageRow;
use crate::shared::model::*;
use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
/// Something a news item names that concerns the projects.
pub struct Mention {
    pub label: String,
    /// True when the item names a vulnerability found in a folder, false when it only names a package in use.
    pub finding: bool,
    pub folders: Vec<String>,
    /// True when it names tracked software rather than a package; `finding` then says that a CVE it names
    /// affects the tracked version, or is exploited in that product.
    pub product: bool,
}

/// Package names that are also ordinary words; a news item has to spell them `name.js` to count.
const COMMON_WORDS: &[&str] = &[
    "account",
    "address",
    "agent",
    "attack",
    "async",
    "base",
    "browser",
    "build",
    "bytes",
    "cache",
    "chrome",
    "client",
    "cloud",
    "code",
    "color",
    "colors",
    "command",
    "common",
    "config",
    "connect",
    "content",
    "context",
    "cookie",
    "core",
    "crypto",
    "data",
    "date",
    "debug",
    "defined",
    "delegates",
    "deploy",
    "digest",
    "either",
    "email",
    "engine",
    "error",
    "errors",
    "escape",
    "events",
    "express",
    "extend",
    "extended",
    "faker",
    "file",
    "files",
    "find",
    "flat",
    "form",
    "forms",
    "formula",
    "framework",
    "fresh",
    "generic",
    "glob",
    "global",
    "hash",
    "host",
    "hosts",
    "html",
    "http",
    "https",
    "icons",
    "image",
    "images",
    "index",
    "inherits",
    "input",
    "install",
    "instant",
    "itself",
    "json",
    "keyring",
    "link",
    "linux",
    "list",
    "local",
    "login",
    "macos",
    "mail",
    "marked",
    "match",
    "media",
    "memory",
    "merge",
    "model",
    "module",
    "motion",
    "native",
    "network",
    "news",
    "next",
    "node",
    "note",
    "notify",
    "number",
    "object",
    "once",
    "open",
    "options",
    "package",
    "parse",
    "password",
    "patch",
    "path",
    "plist",
    "process",
    "proxy",
    "query",
    "random",
    "react",
    "regex",
    "registry",
    "release",
    "remote",
    "request",
    "requests",
    "resolve",
    "rich",
    "router",
    "safe",
    "search",
    "secure",
    "security",
    "send",
    "server",
    "session",
    "shell",
    "signature",
    "site",
    "socket",
    "source",
    "split",
    "state",
    "stream",
    "string",
    "style",
    "table",
    "target",
    "test",
    "text",
    "through",
    "time",
    "token",
    "tools",
    "type",
    "types",
    "update",
    "upload",
    "user",
    "uuid",
    "validator",
    "version",
    "view",
    "wallet",
    "warning",
    "watch",
    "which",
    "windows",
    "word",
    "wheel",
    "write",
    "yargs",
    "zone",
];

/// Lowercase package name -> (is a direct dependency, folders)
type Names = HashMap<String, (bool, Vec<String>)>;
/// CVE -> folders it was found in
type Cves = HashMap<String, Vec<String>>;
/// What news is matched against: installed names and CVEs found.
pub type Index = (Names, Cves);

/// Installed package names and the CVEs found in each folder, to recognise them in news.
pub fn index(s: &State, packages: &[PackageRow]) -> Index {
    let mut by_name = Names::new();
    for f in &s.folders {
        for p in &f.scan.packages {
            let e = by_name.entry(p.name.to_lowercase()).or_default();
            e.0 |= p.direct;
            if !e.1.contains(&f.id) {
                e.1.push(f.id.clone());
            }
        }
    }
    let mut by_cve = Cves::new();
    for p in packages {
        for cve in p.advisories.iter().filter(|a| a.dismissed.is_none()).filter_map(|a| a.cve.as_deref()) {
            let e = by_cve.entry(cve.to_string()).or_default();
            if !e.contains(&p.folder_id) {
                e.push(p.folder_id.clone());
            }
        }
    }

    (by_name, by_cve)
}

/// What a news item names that concerns the projects: CVEs found in them, then installed packages.
pub fn mentions(n: &NewsItem, (by_name, by_cve): &Index) -> Vec<Mention> {
    let mut mentions: Vec<Mention> = vec![];
    for cve in &n.cves {
        if let Some(f) = by_cve.get(cve.as_str()) {
            mentions.push(Mention { label: cve.clone(), finding: true, folders: f.clone(), product: false });
        }
    }
    for label in package_mentions(&format!("{} {}", n.title, n.summary), by_name) {
        let folders = by_name[&label].1.clone();
        mentions.push(Mention { label, finding: false, folders, product: false });
    }
    mentions
}

/// Finds names of installed packages in free text, erring on the side of missing some over false alarms.
fn package_mentions(text: &str, by_name: &Names) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for word in text.split(|c: char| !(c.is_alphanumeric() || "@/-_.".contains(c))) {
        let word = word.trim_matches(['.', '-', '/', '_']).to_lowercase();
        if let Some(stem) = word.strip_suffix(".js").filter(|s| by_name.get(*s).is_some_and(|b| b.0)) {
            if !out.iter().any(|o| o == stem) {
                out.push(stem.into());
            }
            continue;
        }
        let Some((direct, _)) = by_name.get(&word) else {
            continue;
        };
        let distinctive = word.contains(['-', '/', '_']);
        let plain = *direct && word.len() >= 4 && !COMMON_WORDS.contains(&word.as_str());
        if (distinctive || plain) && !out.contains(&word) {
            out.push(word);
        }
    }
    out.truncate(4);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_packages_in_news() {
        let names = [("lodash", true), ("next", true), ("debug", true), ("event-stream", false), ("qs", true)]
            .map(|(n, d)| (n.to_string(), (d, vec!["f".to_string()])))
            .into();
        assert_eq!(package_mentions("Next.js and Lodash hit; debug the event-stream.", &names), ["next", "lodash", "event-stream"]);
        assert!(package_mentions("What comes next? Debug builds", &names).is_empty());
    }

    #[test]
    fn names_cves_found_in_a_folder_first() {
        let mut f = Folder { id: "f".into(), ..Default::default() };
        f.scan.packages.push(Installed { ecosystem: "npm".into(), name: "event-stream".into(), version: "1".into(), ..Default::default() });
        let s = State { folders: vec![f], ..Default::default() };
        let mut by_cve = HashMap::new();
        by_cve.insert("CVE-1".to_string(), vec!["f".to_string()]);
        let index = (index(&s, &[]).0, by_cve);
        let n = NewsItem { title: "CVE-1 in event-stream".into(), cves: vec!["CVE-1".into(), "CVE-2".into()], ..Default::default() };
        let got: Vec<_> = mentions(&n, &index).into_iter().map(|m| (m.label, m.finding)).collect();
        assert_eq!(got, [("CVE-1".to_string(), true), ("event-stream".to_string(), false)]);
    }
}
