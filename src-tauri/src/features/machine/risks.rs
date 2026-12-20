//! What the check of this computer reports: credentials in plain files, editor extensions that just arrived or
//! that the marketplace does not know, and MCP servers that are unpinned or unencrypted.
use super::marketplace;
use crate::shared::findings::{AddRisk, Place, severity};
use crate::shared::model::*;
use crate::shared::text::days_ago;
use std::collections::HashMap;

/// An extension that arrived this recently is called out, as malicious updates are usually found within days.
const FRESH_DAYS: i64 = 7;

/// Credentials in plain files, editor extensions that just arrived and the MCP servers of AI tools.
pub fn risks(m: &Machine, listings: &HashMap<String, Listing>, at_now: i64, add: &mut AddRisk) {
    for c in &m.credentials {
        let advice = match c.kind.as_str() {
            "npm token" => {
                "Log in only when you publish (npm login, then npm logout), or use a granular token with an expiry date. Worms that spread through npm look for exactly this token."
            }
            "PyPI token" => "Use trusted publishing from CI instead of a token on this computer, or keep the token in the system keychain with keyring.",
            "AWS secret key" => "Use IAM Identity Center (aws sso login) or aws-vault, so that only short-lived credentials are on disk.",
            "SSH key without a passphrase" => "Add a passphrase with ssh-keygen -p -f and the file shown, and let the SSH agent or the keychain remember it.",
            "GitHub CLI token" => "Run gh auth login again: recent versions keep the token in the system keychain.",
            "Git password" => "Switch to a credential helper that uses the keychain (osxkeychain, manager or libsecret) and delete this file.",
            _ => "Move it into the tool's keychain or credential helper, or replace it with a short-lived token.",
        };
        add(
            "credential",
            format!("{}|{}", c.path, c.kind),
            severity(&c.severity),
            format!("{} stored in {}", c.kind, c.path),
            "It is saved in plain text. Any program you run, including the install script of a compromised package, can read it and send it away.".into(),
            advice.into(),
            vec![Place { path: c.path.clone(), line: c.line }],
            String::new(),
        );
    }
    for e in &m.extensions {
        let url = if e.editor.starts_with("VS Code") {
            format!("https://marketplace.visualstudio.com/items?itemName={}", e.id)
        } else {
            format!("https://open-vsx.org/extension/{}", e.id.replacen('.', "/", 1))
        };
        let place = vec![Place { path: e.path.clone(), line: 0 }];
        let store = marketplace::label(marketplace::source(&e.editor));
        let listing = listings.get(&marketplace::key(&e.editor, &e.id.to_lowercase()));
        if listing.is_some_and(|l| !l.found) {
            add(
                "extension",
                format!("{}|{}|unlisted", e.editor, e.id),
                "moderate",
                format!("{} is not in the {store}", e.id),
                format!(
                    "{} has it installed, but the {store} does not list it. Marketplaces take malicious extensions down; an extension installed from a file is not listed either.",
                    e.editor
                ),
                "If you did not install it from a file on purpose, uninstall it and check what it could reach: extensions run with all your rights.".into(),
                place,
                String::new(),
            );
            continue;
        }
        let little = listing.filter(|l| !l.verified && l.installs < marketplace::FEW_INSTALLS);
        let known = little.map(|l| format!(" Its publisher is not verified, and the {store} counts {} installs.", l.installs)).unwrap_or_default();
        if e.installed > at_now - FRESH_DAYS * 86_400 {
            add(
                "extension",
                format!("{}|{}@{}", e.editor, e.id, e.version),
                if little.is_some() { "moderate" } else { "low" },
                format!("{} {} is new in {}", e.id, e.version, e.editor),
                format!(
                    "It arrived {}. Extensions run with all your rights, and malicious updates are usually found within days.{known}",
                    days_ago(e.installed, at_now)
                ),
                "If you did not expect it, check the publisher and the change log. Editors can be told not to update extensions by themselves.".into(),
                place,
                url,
            );
        } else if little.is_some() {
            add(
                "extension",
                format!("{}|{}|little-known", e.editor, e.id),
                "low",
                format!("{} comes from a little-known publisher", e.id),
                format!("Extensions run with all your rights.{known}"),
                "Keep it if you know who makes it. Otherwise look for a verified alternative.".into(),
                place,
                url,
            );
        }
    }
    for x in &m.mcp {
        mcp_risks(x, true, add);
    }
}

/// Unpinned or unencrypted MCP servers, and keys written into their settings. `machine` is false for project
/// files, whose keys the secret scan already reports.
pub fn mcp_risks(m: &McpServer, machine: bool, add: &mut AddRisk) {
    let place = vec![Place { path: m.path.clone(), line: 0 }];
    let fetches = matches!(m.launcher.as_str(), "npx" | "bunx" | "pnpm dlx" | "yarn dlx" | "uvx" | "pipx run" | "docker" | "podman");
    if fetches && !m.package.is_empty() && m.version.is_none() {
        let image = matches!(m.launcher.as_str(), "docker" | "podman");
        add(
            "mcp",
            format!("{}|{}|unpinned", m.path, m.name),
            "moderate",
            format!("MCP server {} is not pinned", m.name),
            format!(
                "It is started with {} {}, which {} every time. Whoever can publish it can change the code that runs with access to your files and keys.",
                m.launcher,
                m.package,
                if image { "pulls whatever the tag points to" } else { "downloads the newest release" }
            ),
            if image {
                "Pin the image to its digest (image@sha256:…) and update it on purpose."
            } else {
                "Pin an exact version, such as name@1.2.3, and update it on purpose."
            }
            .into(),
            place.clone(),
            String::new(),
        );
    }
    let plain_http = m.url.starts_with("http://") && !["http://localhost", "http://127.0.0.1", "http://[::1]"].iter().any(|l| m.url.starts_with(l));
    if plain_http {
        add(
            "mcp",
            format!("{}|{}|http", m.path, m.name),
            "moderate",
            format!("MCP server {} is reached without encryption", m.name),
            "Its address starts with http://, so anyone on the network can read and change what your AI tool sends and receives.".into(),
            "Use the https:// address of the server.".into(),
            place.clone(),
            String::new(),
        );
    }
    if machine && !m.secrets.is_empty() {
        add(
            "mcp",
            format!("{}|{}|keys", m.path, m.name),
            "low",
            format!("Keys written into the settings of MCP server {}", m.name),
            format!("The {} is stored in plain text in {}, where every MCP server and package you run can read it.", m.secrets.join(", "), m.path),
            "Where the client supports it, pass keys from environment variables or the system keychain instead.".into(),
            place,
            String::new(),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn weighs_extensions_by_their_marketplace_listing() {
        let ext = |id: &str, editor: &str, age: i64| Extension {
            id: id.into(),
            version: "1.0.0".into(),
            editor: editor.into(),
            path: id.into(),
            installed: now() - age,
        };
        let machine = Machine {
            scanned: 1,
            extensions: vec![
                ext("gone.away", "VS Code", 90 * 86_400),
                ext("Nobody.Tool", "Cursor", 3600),
                ext("small.old", "VS Code", 90 * 86_400),
                ext("big.old", "VS Code", 90 * 86_400),
            ],
            ..Default::default()
        };
        let mut listings = HashMap::new();
        let listing = |found, verified, installs| Listing { checked: 1, found, verified, installs };
        listings.insert("vscode|gone.away".into(), listing(false, false, 0));
        listings.insert("openvsx|nobody.tool".into(), listing(true, false, 12));
        listings.insert("vscode|small.old".into(), listing(true, false, 40));
        listings.insert("vscode|big.old".into(), listing(true, false, 2_000_000));
        let mut found = vec![];
        risks(&machine, &listings, now(), &mut |_, _, severity, title, detail, _, _, _| found.push((severity, title, detail)));
        found.sort_by_key(|f| (crate::shared::findings::rank(f.0), f.1.clone()));
        let short: Vec<_> = found.iter().map(|x| (x.1.as_str(), x.0)).collect();
        assert_eq!(
            short,
            [
                ("Nobody.Tool 1.0.0 is new in Cursor", "moderate"),
                ("gone.away is not in the VS Code Marketplace", "moderate"),
                ("small.old comes from a little-known publisher", "low"),
            ]
        );
        assert!(found[0].2.ends_with("the Open VSX counts 12 installs."));
    }

    #[test]
    fn reports_unpinned_and_unencrypted_mcp_servers() {
        let server = McpServer {
            name: "fs".into(),
            path: ".mcp.json".into(),
            launcher: "npx".into(),
            package: "@x/fs".into(),
            url: "http://mcp.example.com".into(),
            secrets: vec!["GitHub token".into()],
            ..Default::default()
        };
        let mut ids = vec![];
        mcp_risks(&server, false, &mut |_, id, _, _, _, _, _, _| ids.push(id));
        assert_eq!(ids, [".mcp.json|fs|unpinned", ".mcp.json|fs|http"]);
        ids.clear();
        let local = McpServer { url: "http://localhost:3000".into(), version: Some("1.0.0".into()), ..server };
        mcp_risks(&local, true, &mut |_, id, _, _, _, _, _, _| ids.push(id));
        assert_eq!(ids, [".mcp.json|fs|keys"]);
    }
}
