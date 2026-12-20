//! The developer's own computer, where supply-chain attacks land: credentials kept in plain files,
//! globally installed tools, editor extensions and the MCP servers that AI tools start.
//!
//! Only reads files. Credential values are never kept, only what they are and where.
mod marketplace;
mod risks;

pub use marketplace::{lookup as lookup_listings, source as marketplace};
pub use risks::{mcp_risks, risks};

use crate::features::secrets;
use crate::shared::model::*;
use crate::shared::naming::py_name;
use crate::shared::{tools, version};
use serde_json::Value;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

/// The user's home folder, if it exists.
pub fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from).filter(|h| h.is_dir())
}

/// `~/.npmrc` for a file in the home folder, the full path otherwise.
fn tilde(home: &Path, path: &Path) -> String {
    match path.strip_prefix(home) {
        Ok(rel) => format!("~/{}", rel.to_string_lossy().replace('\\', "/")),
        Err(_) => path.to_string_lossy().into_owned(),
    }
}

/// The real path behind what `tilde` shows.
pub fn expand(home: &Path, shown: &str) -> PathBuf {
    shown.strip_prefix("~/").map_or_else(|| PathBuf::from(shown), |rel| home.join(rel))
}

fn read(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    (meta.is_file() && meta.len() <= 2_000_000).then(|| std::fs::read_to_string(path).ok()).flatten()
}

/// Checks this computer: stored credentials, globally installed tools, editor extensions and MCP servers.
pub fn scan(home: &Path) -> Machine {
    let mut out = Machine { scanned: now(), ..Default::default() };
    out.credentials = credentials(home);
    out.packages = tools(home);
    out.extensions = extensions(home);
    for (path, text) in mcp_files(home).iter().filter_map(|p| Some((p, read(p)?))) {
        out.mcp.extend(mcp_servers(&text, &tilde(home, path)));
    }
    let pinned = out.mcp.iter().filter_map(|m| {
        let ecosystem = match m.launcher.as_str() {
            "npx" | "bunx" | "pnpm dlx" | "yarn dlx" => "npm",
            "uvx" | "pipx run" => "PyPI",
            _ => return None,
        };
        Some(Installed {
            ecosystem: ecosystem.into(),
            name: m.package.clone(),
            version: m.version.clone()?,
            direct: true,
            dev: false,
            lockfile: m.path.clone(),
            via: vec![],
        })
    });
    let mut seen = HashSet::new();
    let pinned: Vec<Installed> = pinned.filter(|p| seen.insert((p.name.clone(), p.version.clone(), p.lockfile.clone()))).collect();
    out.packages.extend(pinned);
    out
}

/// Every file the scan names, so only those can be shown in the file manager.
pub fn places(m: &Machine) -> HashSet<String> {
    let mut out: HashSet<String> = m.credentials.iter().map(|c| c.path.clone()).collect();
    out.extend(m.packages.iter().map(|p| p.lockfile.clone()));
    out.extend(m.extensions.iter().map(|e| e.path.clone()));
    out.extend(m.mcp.iter().map(|x| x.path.clone()));
    out
}

// ---------------------------------------------------------------- credentials

fn cred(kind: &str, severity: &str, path: String, line: usize) -> Credential {
    Credential { kind: kind.into(), severity: severity.into(), path, line }
}

/// A value that is really there, not a reference to an environment variable.
fn literal(v: &str) -> bool {
    let v = v.trim().trim_matches(['"', '\'']);
    !v.is_empty() && !v.starts_with("${") && !v.starts_with('$')
}

/// `(line, key, value)` of `key = value` and `key: value` lines, comments left out.
fn pairs(text: &str) -> impl Iterator<Item = (usize, String, &str)> {
    text.lines().enumerate().filter_map(|(i, l)| {
        let l = l.trim();
        if l.starts_with(['#', ';']) {
            return None;
        }
        let (k, v) = l.split_once('=').or_else(|| l.split_once(": "))?;
        Some((i + 1, k.trim().to_lowercase(), v.trim()))
    })
}

fn credentials(home: &Path) -> Vec<Credential> {
    let mut out = vec![];
    let file = |rel: &str| home.join(rel);
    let shown = |rel: &str| format!("~/{rel}");

    if let Some(t) = read(&file(".npmrc")) {
        let found = pairs(&t).find(|(_, k, v)| (k.ends_with("_authtoken") || k.ends_with("_auth") || k.ends_with("_password")) && literal(v));
        out.extend(found.map(|(line, ..)| cred("npm token", "high", shown(".npmrc"), line)));
    }
    if let Some(t) = read(&file(".pypirc")) {
        let found = pairs(&t).find(|(_, k, v)| k == "password" && literal(v));
        out.extend(found.map(|(line, ..)| cred("PyPI token", "high", shown(".pypirc"), line)));
    }
    if let Some(t) = read(&file(".aws/credentials")) {
        let found = pairs(&t).find(|(_, k, v)| k == "aws_secret_access_key" && literal(v));
        out.extend(found.map(|(line, ..)| cred("AWS secret key", "high", shown(".aws/credentials"), line)));
    }
    if let Some(t) = read(&file(".git-credentials")) {
        let found = t.lines().position(|l| l.contains("://") && l.contains('@') && l.contains(':'));
        out.extend(found.map(|i| cred("Git password", "high", shown(".git-credentials"), i + 1)));
    }
    if let Some(t) = read(&file(".netrc")) {
        let found = t.lines().position(|l| l.split_whitespace().collect::<Vec<_>>().windows(2).any(|w| w[0] == "password" && literal(w[1])));
        out.extend(found.map(|i| cred("Password in .netrc", "high", shown(".netrc"), i + 1)));
    }
    if let Some(t) = read(&file(".config/gh/hosts.yml")) {
        let found = pairs(&t).find(|(_, k, v)| k == "oauth_token" && literal(v));
        out.extend(found.map(|(line, ..)| cred("GitHub CLI token", "high", shown(".config/gh/hosts.yml"), line)));
    }
    if let Some(t) = read(&file(".docker/config.json")) {
        let v: Value = serde_json::from_str(&t).unwrap_or_default();
        let stored = v["auths"]
            .as_object()
            .into_iter()
            .flatten()
            .any(|(_, a)| a["auth"].as_str().is_some_and(literal) || a["identitytoken"].as_str().is_some_and(literal));
        if stored {
            out.push(cred("Container registry password", "moderate", shown(".docker/config.json"), 0));
        }
    }
    if let Some(t) = read(&file(".kube/config")) {
        let found = pairs(&t).find(|(_, k, v)| matches!(k.trim_start_matches("- "), "token" | "client-key-data" | "password") && literal(v));
        out.extend(found.map(|(line, ..)| cred("Kubernetes credentials", "moderate", shown(".kube/config"), line)));
    }
    let gcloud = ".config/gcloud/application_default_credentials.json";
    if read(&file(gcloud)).is_some_and(|t| t.contains("\"refresh_token\"") || t.contains("\"private_key\"")) {
        out.push(cred("Google Cloud credentials", "moderate", shown(gcloud), 0));
    }
    let ssh = std::fs::read_dir(file(".ssh")).into_iter().flatten().flatten();
    let mut keys: Vec<PathBuf> = ssh.map(|e| e.path()).filter(|p| p.extension().is_none_or(|e| e != "pub")).collect();
    keys.sort();
    for key in keys {
        if read(&key).and_then(|t| ssh_key_encrypted(&t)) == Some(false) {
            out.push(cred("SSH key without a passphrase", "moderate", tilde(home, &key), 0));
        }
    }
    out
}

/// Whether a private key file is protected by a passphrase; None if it is no private key.
fn ssh_key_encrypted(text: &str) -> Option<bool> {
    if text.contains("BEGIN ENCRYPTED PRIVATE KEY") {
        return Some(true);
    }
    if text.contains("BEGIN OPENSSH PRIVATE KEY") {
        let body: String = text.lines().filter(|l| !l.starts_with("-----")).collect();
        let data = base64(&body)?;
        let rest = data.strip_prefix(b"openssh-key-v1\0")?;
        let len = u32::from_be_bytes(rest.get(..4)?.try_into().ok()?) as usize;
        return Some(rest.get(4..4 + len)? != b"none");
    }
    if text.contains("BEGIN RSA PRIVATE KEY") || text.contains("BEGIN EC PRIVATE KEY") || text.contains("BEGIN DSA PRIVATE KEY") {
        return Some(text.contains("ENCRYPTED"));
    }
    text.contains("BEGIN PRIVATE KEY").then_some(false)
}

fn base64(s: &str) -> Option<Vec<u8>> {
    let mut out = vec![];
    let (mut buf, mut bits) = (0u32, 0);
    for c in s.bytes().filter(|c| !c.is_ascii_whitespace() && *c != b'=') {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        buf = (buf << 6) | v as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
            buf &= (1 << bits) - 1;
        }
    }
    Some(out)
}

// ---------------------------------------------------------------- tools

fn tools(home: &Path) -> Vec<Installed> {
    let mut out = vec![];
    // npm's own answer first: it knows prefixes set in .npmrc.
    let asked = tools::run_blocking("npm", &["root", "-g"], home, None).ok().map(|b| PathBuf::from(String::from_utf8_lossy(&b).trim()));
    let nvm = std::fs::read_dir(home.join(".nvm/versions/node")).into_iter().flatten().flatten().map(|e| e.path().join("lib/node_modules"));
    let fixed = ["/opt/homebrew/lib/node_modules", "/usr/local/lib/node_modules"].map(PathBuf::from);
    let mut roots: Vec<PathBuf> = asked.into_iter().chain(nvm).chain(fixed).chain([home.join(".npm-global/lib/node_modules")]).collect();
    roots.retain(|r| r.is_dir());
    let mut seen = HashSet::new();
    roots.retain(|r| seen.insert(r.canonicalize().unwrap_or_else(|_| r.clone())));
    for root in roots {
        out.extend(npm_globals(&root, &tilde(home, &root)));
    }
    for dir in [".local/pipx/venvs", ".local/share/pipx/venvs", ".local/share/uv/tools"].map(|d| home.join(d)) {
        for venv in std::fs::read_dir(&dir).into_iter().flatten().flatten().map(|e| e.path()) {
            out.extend(python_tool(&venv, &tilde(home, &venv)));
        }
    }
    if let Some(t) = read(&home.join(".cargo/.crates2.json")) {
        out.extend(cargo_installs(&t));
    }
    out
}

fn npm_globals(root: &Path, shown: &str) -> Vec<Installed> {
    let mut dirs = vec![];
    for e in std::fs::read_dir(root).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('@') {
            dirs.extend(std::fs::read_dir(e.path()).into_iter().flatten().flatten().map(|s| s.path()));
        } else if !name.starts_with('.') {
            dirs.push(e.path());
        }
    }
    dirs.sort();
    dirs.iter()
        .filter_map(|d| {
            let v: Value = serde_json::from_str(&read(&d.join("package.json"))?).ok()?;
            Some(Installed {
                ecosystem: "npm".into(),
                name: v["name"].as_str()?.into(),
                version: v["version"].as_str()?.into(),
                direct: true,
                dev: false,
                lockfile: shown.into(),
                via: vec![],
            })
        })
        .collect()
}

/// The main package of a pipx or uv tool environment, found by its dist-info folder.
fn python_tool(venv: &Path, shown: &str) -> Option<Installed> {
    let tool = py_name(&venv.file_name()?.to_string_lossy());
    let libs = ["lib", "Lib"].iter().flat_map(|l| std::fs::read_dir(venv.join(l)).into_iter().flatten().flatten()).map(|e| e.path());
    let site: Vec<PathBuf> =
        libs.flat_map(|p| if p.ends_with("site-packages") { vec![p] } else { vec![p.join("site-packages")] }).filter(|p| p.is_dir()).collect();
    for dir in site {
        for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let Some((pkg, ver)) = name.strip_suffix(".dist-info").and_then(|n| n.rsplit_once('-')) else {
                continue;
            };
            if py_name(pkg) == tool {
                return Some(Installed {
                    ecosystem: "PyPI".into(),
                    name: tool,
                    version: ver.into(),
                    direct: true,
                    dev: false,
                    lockfile: shown.into(),
                    via: vec![],
                });
            }
        }
    }
    None
}

fn cargo_installs(text: &str) -> Vec<Installed> {
    let v: Value = serde_json::from_str(text).unwrap_or_default();
    let mut out: Vec<Installed> = v["installs"]
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(k, _)| {
            let mut parts = k.splitn(3, ' ');
            let (name, version, source) = (parts.next()?, parts.next()?, parts.next()?);
            source.contains("crates.io-index").then(|| Installed {
                ecosystem: "crates.io".into(),
                name: name.into(),
                version: version.into(),
                direct: true,
                dev: false,
                lockfile: "~/.cargo/bin".into(),
                via: vec![],
            })
        })
        .collect();
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

// ---------------------------------------------------------------- editor extensions

const EDITORS: &[(&str, &str)] = &[
    (".vscode/extensions", "VS Code"),
    (".vscode-insiders/extensions", "VS Code Insiders"),
    (".cursor/extensions", "Cursor"),
    (".windsurf/extensions", "Windsurf"),
    (".vscode-oss/extensions", "VSCodium"),
];

fn extensions(home: &Path) -> Vec<Extension> {
    let mut out = vec![];
    for (dir, editor) in EDITORS {
        let root = home.join(dir);
        // Replaced versions stay on disk until the editor restarts; it lists them here.
        let obsolete: HashMap<String, Value> = read(&root.join(".obsolete")).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        let mut newest: HashMap<String, Extension> = HashMap::new();
        for e in std::fs::read_dir(&root).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || obsolete.contains_key(&name) {
                continue;
            }
            let Some(v) = read(&e.path().join("package.json")).and_then(|t| serde_json::from_str::<Value>(&t).ok()) else {
                continue;
            };
            let (Some(publisher), Some(id), Some(version)) = (v["publisher"].as_str(), v["name"].as_str(), v["version"].as_str()) else {
                continue;
            };
            let meta = e.metadata().ok();
            let installed = meta.and_then(|m| m.created().or_else(|_| m.modified()).ok()).map_or(0, |t| chrono::DateTime::<chrono::Utc>::from(t).timestamp());
            let ext = Extension {
                id: format!("{publisher}.{id}").to_lowercase(),
                version: version.into(),
                editor: (*editor).into(),
                path: tilde(home, &e.path()),
                installed,
            };
            match newest.get(&ext.id) {
                Some(have) if version::compare(&have.version, &ext.version).is_ge() => {}
                _ => {
                    newest.insert(ext.id.clone(), ext);
                }
            }
        }
        let mut list: Vec<Extension> = newest.into_values().collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        out.extend(list);
    }
    out
}

// ---------------------------------------------------------------- MCP servers

fn mcp_files(home: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> =
        [".claude.json", ".cursor/mcp.json", ".codeium/windsurf/mcp_config.json", ".gemini/settings.json"].iter().map(|f| home.join(f)).collect();
    let app_support = if cfg!(target_os = "macos") {
        Some(home.join("Library/Application Support"))
    } else if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else {
        Some(home.join(".config"))
    };
    if let Some(dir) = app_support {
        out.push(dir.join("Claude/claude_desktop_config.json"));
        out.push(dir.join("Code/User/mcp.json"));
        out.push(dir.join("Cursor/User/mcp.json"));
    }
    out
}

/// Project files that configure MCP servers.
pub fn is_mcp_config(rel: &str) -> bool {
    let rel = format!("/{}", rel.replace('\\', "/"));
    rel.ends_with("/.mcp.json") || rel.ends_with("/.cursor/mcp.json") || rel.ends_with("/.vscode/mcp.json")
}

/// The servers a config file describes. Claude Code keeps servers per project, so those are read too.
pub fn mcp_servers(text: &str, path: &str) -> Vec<McpServer> {
    let Ok(root) = json5::from_str::<Value>(text) else {
        return vec![];
    };
    let mut lists: Vec<&Value> = vec![&root["mcpServers"], &root["servers"], &root["mcp"]["servers"]];
    lists.extend(root["projects"].as_object().into_iter().flatten().map(|(_, p)| &p["mcpServers"]));
    let mut out = vec![];
    for (name, cfg) in lists.into_iter().filter_map(Value::as_object).flatten() {
        let mut server = launch(cfg);
        server.name = name.clone();
        server.path = path.into();
        server.secrets = keys_in(cfg);
        out.push(server);
    }
    out
}

fn launch(cfg: &Value) -> McpServer {
    let url = ["url", "serverUrl", "httpUrl"].iter().find_map(|k| cfg[*k].as_str()).unwrap_or_default().to_string();
    let command = cfg["command"].as_str().unwrap_or_default();
    let mut args: Vec<&str> = cfg["args"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
    // Some clients take the whole command line in one string.
    if args.is_empty() && command.contains(' ') {
        args = command.split_whitespace().skip(1).collect();
    }
    let program = command.split_whitespace().next().unwrap_or_default();
    let program = program.rsplit(['/', '\\']).next().unwrap_or_default().trim_end_matches(".cmd").trim_end_matches(".exe");
    let sub = args.first().copied().unwrap_or_default();
    let (launcher, rest): (String, &[&str]) = match program {
        "npx" | "bunx" | "uvx" => (program.into(), &args[..]),
        "pnpm" | "yarn" if sub == "dlx" => (format!("{program} dlx"), &args[1..]),
        "pipx" if sub == "run" => ("pipx run".into(), &args[1..]),
        "docker" | "podman" if sub == "run" => (program.into(), &args[1..]),
        _ => (program.into(), &[]),
    };
    let spec = match launcher.as_str() {
        "docker" | "podman" => image_arg(rest),
        "uvx" => rest.iter().position(|a| *a == "--from").and_then(|i| rest.get(i + 1)).or_else(|| rest.iter().find(|a| !a.starts_with('-'))).copied(),
        _ => rest
            .iter()
            .position(|a| matches!(*a, "-p" | "--package"))
            .and_then(|i| rest.get(i + 1))
            .or_else(|| rest.iter().find(|a| !a.starts_with('-')))
            .copied(),
    };
    let (package, version) = spec.map_or((String::new(), None), |s| split_spec(&launcher, s));
    McpServer { launcher, package, version, url, ..Default::default() }
}

/// The image of `docker run`, skipping options and their values.
fn image_arg<'a>(args: &[&'a str]) -> Option<&'a str> {
    const WITH_VALUE: &[&str] = &[
        "-e",
        "--env",
        "-v",
        "--volume",
        "-p",
        "--publish",
        "--name",
        "--network",
        "--mount",
        "--env-file",
        "-w",
        "--workdir",
        "-u",
        "--user",
        "--entrypoint",
        "--platform",
    ];
    let mut skip = false;
    for a in args {
        if std::mem::take(&mut skip) {
            continue;
        }
        if a.starts_with('-') {
            skip = WITH_VALUE.contains(a);
            continue;
        }
        return Some(a);
    }
    None
}

/// (package, exact version if pinned)
fn split_spec(launcher: &str, spec: &str) -> (String, Option<String>) {
    let exact = |v: &str| v.starts_with(|c: char| c.is_ascii_digit()) && v.chars().all(|c| c.is_ascii_alphanumeric() || ".-+".contains(c));
    match launcher {
        "docker" | "podman" => match spec.split_once("@sha256:") {
            Some((image, digest)) => (image.into(), Some(format!("sha256:{}", &digest[..digest.len().min(12)]))),
            None => (spec.into(), None),
        },
        "uvx" | "pipx run" => {
            let (name, v) = spec.split_once("==").or_else(|| spec.split_once('@')).unwrap_or((spec, ""));
            (py_name(name), Some(v.to_string()).filter(|v| exact(v)))
        }
        _ => match spec.rfind('@').filter(|i| *i > 0) {
            Some(i) => (spec[..i].into(), Some(spec[i + 1..].to_string()).filter(|v| exact(v))),
            None => (spec.into(), None),
        },
    }
}

/// Names of the keys written into a server's settings, never the keys.
fn keys_in(cfg: &Value) -> Vec<String> {
    let mut found = vec![];
    let text = [&cfg["env"], &cfg["args"], &cfg["headers"], &cfg["command"], &cfg["url"]].iter().map(|v| v.to_string()).collect::<Vec<_>>().join("\n");
    secrets::find(&text, "", &mut found);
    let known: BTreeSet<String> = found.into_iter().map(|s| s.rule).collect();
    if !known.is_empty() {
        return known.into_iter().collect();
    }
    // No known format: fall back to variables whose names say what they hold.
    let named = |k: &str| ["TOKEN", "SECRET", "PASSWORD", "API_KEY", "APIKEY", "ACCESS_KEY", "PRIVATE_KEY"].iter().any(|w| k.to_uppercase().contains(w));
    let mut out = vec![];
    for map in [&cfg["env"], &cfg["headers"]] {
        for (k, v) in map.as_object().into_iter().flatten() {
            let value = v.as_str().unwrap_or_default();
            let bearer = k.eq_ignore_ascii_case("authorization") && value.len() > 16 && !value.contains("${");
            if (named(k) && literal(value) && value.len() >= 12) || bearer {
                out.push(format!("value of {k}"));
            }
        }
    }
    out
}

/// Extensions the marketplaces should be asked about: those without an answer from the last week. Empty unless the
/// user allowed the lookup.
pub fn listings_due(s: &State, at: i64) -> Vec<(String, String)> {
    if !s.settings.machine || !s.settings.extension_lookup {
        return vec![];
    }
    let fresh = at - 7 * 86_400;
    let all: BTreeSet<(String, String)> = s.machine.extensions.iter().map(|e| (marketplace(&e.editor).to_string(), e.id.to_lowercase())).collect();
    all.into_iter().filter(|(src, id)| s.listings.get(&format!("{src}|{id}")).is_none_or(|l| l.checked < fresh)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    fn write(home: &Path, rel: &str, text: &str) {
        let p = home.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, text).unwrap();
    }

    #[test]
    fn finds_credentials_in_plain_files() {
        let d = home();
        let h = d.path();
        write(h, ".npmrc", "registry=https://registry.npmjs.org/\n//registry.npmjs.org/:_authToken=npm_abcdefghijklmnopqrstuvwxyz0123456789\n");
        write(h, ".pypirc", "[pypi]\nusername = __token__\npassword = ${PYPI_TOKEN}\n");
        write(h, ".aws/credentials", "[default]\naws_access_key_id = AKIA...\naws_secret_access_key = abc/def\n");
        write(h, ".docker/config.json", r#"{"auths":{"ghcr.io":{"auth":"dXNlcjpwYXNz"}}}"#);
        write(h, ".config/gh/hosts.yml", "github.com:\n    user: me\n    git_protocol: https\n");
        let found: Vec<(String, String, usize)> = credentials(h).into_iter().map(|c| (c.kind, c.path, c.line)).collect();
        assert_eq!(
            found,
            [
                ("npm token".to_string(), "~/.npmrc".to_string(), 2),
                ("AWS secret key".into(), "~/.aws/credentials".into(), 3),
                ("Container registry password".into(), "~/.docker/config.json".into(), 0),
            ]
        );
    }

    #[test]
    fn tells_protected_ssh_keys_apart() {
        // openssh-key-v1\0 followed by the cipher name, base64 encoded.
        let key = |cipher: &str| {
            let mut data = b"openssh-key-v1\0".to_vec();
            data.extend((cipher.len() as u32).to_be_bytes());
            data.extend(cipher.as_bytes());
            let table = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
            let mut b64 = String::new();
            for chunk in data.chunks(3) {
                let n = chunk.iter().enumerate().fold(0u32, |n, (i, b)| n | (*b as u32) << (16 - 8 * i));
                for i in 0..=chunk.len() {
                    b64.push(table[(n >> (18 - 6 * i) & 63) as usize] as char);
                }
            }
            format!("-----BEGIN OPENSSH PRIVATE KEY-----\n{b64}\n-----END OPENSSH PRIVATE KEY-----\n")
        };
        assert_eq!(ssh_key_encrypted(&key("none")), Some(false));
        assert_eq!(ssh_key_encrypted(&key("aes256-ctr")), Some(true));
        assert_eq!(ssh_key_encrypted("-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n"), Some(true));
        assert_eq!(ssh_key_encrypted("-----BEGIN PRIVATE KEY-----\nMII"), Some(false));
        assert_eq!(ssh_key_encrypted("ssh-ed25519 AAAA me@host"), None);

        let d = home();
        write(d.path(), ".ssh/id_ed25519", &key("none"));
        write(d.path(), ".ssh/id_ed25519.pub", "ssh-ed25519 AAAA");
        write(d.path(), ".ssh/work", &key("aes256-ctr"));
        let found: Vec<String> = credentials(d.path()).into_iter().map(|c| c.path).collect();
        assert_eq!(found, ["~/.ssh/id_ed25519"]);
    }

    #[test]
    fn lists_global_tools() {
        let d = home();
        let h = d.path();
        write(h, "g/node_modules/typescript/package.json", r#"{"name":"typescript","version":"5.4.0"}"#);
        write(h, "g/node_modules/@scope/cli/package.json", r#"{"name":"@scope/cli","version":"1.0.0"}"#);
        let npm: Vec<(String, String)> = npm_globals(&h.join("g/node_modules"), "~/g").into_iter().map(|p| (p.name, p.version)).collect();
        assert_eq!(npm, [("@scope/cli".to_string(), "1.0.0".to_string()), ("typescript".into(), "5.4.0".into())]);

        write(h, ".local/pipx/venvs/black/lib/python3.12/site-packages/black-24.1.0.dist-info/METADATA", "");
        write(h, ".local/pipx/venvs/black/lib/python3.12/site-packages/click-8.1.7.dist-info/METADATA", "");
        let py = python_tool(&h.join(".local/pipx/venvs/black"), "~/.local/pipx/venvs/black").unwrap();
        assert_eq!((py.name.as_str(), py.version.as_str()), ("black", "24.1.0"));

        let cargo =
            cargo_installs(r#"{"installs":{"ripgrep 14.1.0 (registry+https://github.com/rust-lang/crates.io-index)":{},"mine 0.1.0 (path+file:///x)":{}}}"#);
        assert_eq!(cargo.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["ripgrep"]);
    }

    #[test]
    fn keeps_the_newest_extension_that_is_not_obsolete() {
        let d = home();
        let h = d.path();
        let ext = |dir: &str, v: &str| {
            write(h, &format!(".vscode/extensions/{dir}/package.json"), &format!(r#"{{"publisher":"Acme","name":"tool","version":"{v}"}}"#))
        };
        ext("acme.tool-1.0.0", "1.0.0");
        ext("acme.tool-1.2.0", "1.2.0");
        ext("acme.tool-2.0.0", "2.0.0");
        write(h, ".vscode/extensions/.obsolete", r#"{"acme.tool-2.0.0":true}"#);
        let found = extensions(h);
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].id.as_str(), found[0].version.as_str(), found[0].editor.as_str()), ("acme.tool", "1.2.0", "VS Code"));
        assert!(found[0].installed > 0);
    }

    #[test]
    fn reads_mcp_servers() {
        let config = r#"{
            // comments are allowed
            "mcpServers": {
                "fs": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"] },
                "pinned": { "command": "/usr/local/bin/npx", "args": ["-y", "@acme/mcp@1.4.2"], "env": { "GITHUB_TOKEN": "ghp_R8x2Kq9LmZt4Wv7Yp3Nc6Hd1Fs5Jb0Gu2Ae8Qw" } },
                "py": { "command": "uvx", "args": ["--from", "mcp-server-git==0.6.2", "mcp-server-git"] },
                "box": { "command": "docker", "args": ["run", "-i", "--rm", "-e", "TOKEN", "ghcr.io/acme/mcp:latest"] },
                "local": { "command": "node", "args": ["server.js"], "env": { "API_KEY": "${API_KEY}" } },
                "remote": { "url": "http://mcp.example.com/sse", "headers": { "Authorization": "Bearer abcdefghijklmnopqrstuvwxyz" } }
            },
            "projects": { "/work/x": { "mcpServers": { "inner": { "command": "bunx", "args": ["tool@latest"] } } } }
        }"#;
        let found = mcp_servers(config, "~/.claude.json");
        let short: Vec<_> = found.iter().map(|s| (s.name.as_str(), s.launcher.as_str(), s.package.as_str(), s.version.as_deref())).collect();
        assert_eq!(
            short,
            [
                ("box", "docker", "ghcr.io/acme/mcp:latest", None),
                ("fs", "npx", "@modelcontextprotocol/server-filesystem", None),
                ("local", "node", "", None),
                ("pinned", "npx", "@acme/mcp", Some("1.4.2")),
                ("py", "uvx", "mcp-server-git", Some("0.6.2")),
                ("remote", "", "", None),
                ("inner", "bunx", "tool", None),
            ]
        );
        let secrets = |n: &str| found.iter().find(|s| s.name == n).unwrap().secrets.clone();
        assert_eq!(secrets("pinned"), ["GitHub token"]);
        assert_eq!(secrets("remote"), ["value of Authorization"]);
        assert!(secrets("local").is_empty());
        assert_eq!(found.iter().find(|s| s.name == "remote").unwrap().url, "http://mcp.example.com/sse");
        assert!(mcp_servers("not json", "x").is_empty());
    }

    #[test]
    fn checks_pinned_mcp_packages() {
        let d = home();
        write(
            d.path(),
            ".cursor/mcp.json",
            r#"{"mcpServers":{"a":{"command":"npx","args":["@acme/mcp@1.4.2"]},"b":{"command":"npx","args":["@acme/mcp@1.4.2"]}}}"#,
        );
        let m = scan(d.path());
        let pinned: Vec<_> = m.packages.iter().filter(|p| p.lockfile == "~/.cursor/mcp.json").map(|p| (p.name.as_str(), p.version.as_str())).collect();
        assert_eq!(pinned, [("@acme/mcp", "1.4.2")]);
        assert!(places(&m).contains("~/.cursor/mcp.json"));
        assert_eq!(expand(d.path(), "~/.cursor/mcp.json"), d.path().join(".cursor/mcp.json"));
    }

    #[test]
    #[ignore = "reads this computer"]
    fn live_scans_this_computer() {
        let m = scan(&super::home().unwrap());
        // Counts only: what was found stays on this computer, also in test output.
        println!("tools {} extensions {} mcp {} credentials {}", m.packages.len(), m.extensions.len(), m.mcp.len(), m.credentials.len());
    }

    #[test]
    fn recognises_project_configs() {
        assert!(is_mcp_config(".mcp.json"));
        assert!(is_mcp_config("app/.vscode/mcp.json"));
        assert!(!is_mcp_config("mcp.json"));
    }

    #[test]
    fn asks_about_extensions_once_a_week_when_allowed() {
        let ext = |id: &str| Extension { id: id.into(), editor: "VS Code".into(), ..Default::default() };
        let mut s = State::default();
        s.machine.extensions = vec![ext("A.Tool"), ext("b.known"), ext("a.tool")];
        s.listings.insert("vscode|b.known".into(), Listing { checked: 10 * 86_400, ..Default::default() });
        assert!(listings_due(&s, 11 * 86_400).is_empty());
        s.settings.extension_lookup = true;
        assert_eq!(listings_due(&s, 11 * 86_400), [("vscode".to_string(), "a.tool".to_string())]);
        assert_eq!(listings_due(&s, 20 * 86_400).len(), 2);
    }
}
