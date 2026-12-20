//! Threats beyond known CVEs: leaked secrets, unpinned GitHub Actions, very new releases, install
//! scripts, container images and software past its end of life.
//!
//! `find` only reads files. Nothing it finds leaves the computer, and secrets are never stored.
use crate::lockfiles::py_name;
use crate::model::*;
use crate::scan::{is_skipped, is_test, relative};
use crate::intel;
use ignore::WalkBuilder;
use regex::{Regex, RegexSet};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

/// A release younger than this is called out: most malicious releases are pulled within days.
pub const FRESH_DAYS: i64 = 7;
/// Announce the end of support this long ahead.
const EOL_NOTICE_DAYS: i64 = 90;
const MAX_FILE: u64 = 1_000_000;
/// Hidden folders worth reading. Others hold caches and tool state.
const HIDDEN_DIRS: &[&str] = &[".github", ".circleci", ".gitlab", ".devcontainer", ".docker", ".vscode", ".cursor", ".husky", ".config"];

// ---------------------------------------------------------------- reading a folder

pub fn find(root: &Path, packages: &[Installed]) -> Threats {
    let mut out = Threats { owner: owner(root), ..Default::default() };
    let walker = WalkBuilder::new(root)
        .parents(false)
        .hidden(false)
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            e.depth() == 0
                || !e.file_type().is_some_and(|t| t.is_dir())
                || (!is_skipped(&name) && (!name.starts_with('.') || HIDDEN_DIRS.contains(&&*name)))
        })
        .build();
    for entry in walker.flatten().filter(|e| e.file_type().is_some_and(|t| t.is_file())) {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_unreadable(&name) || entry.metadata().is_ok_and(|m| m.len() > MAX_FILE) {
            continue;
        }
        // Outside git nothing says whether an .env file would be shared, so leave it alone.
        if is_env(&name) && !in_git(root, path) {
            continue;
        }
        let Some(text) = std::fs::read(path).ok().filter(|b| !b.iter().take(1024).any(|c| *c == 0)).and_then(|b| String::from_utf8(b).ok())
        else {
            continue;
        };
        let rel = relative(root, path);
        secrets(&text, &rel, &mut out.secrets);
        if crate::machine::is_mcp_config(&rel) {
            out.mcp.extend(crate::machine::mcp_servers(&text, &rel));
        } else if is_workflow(&rel) {
            workflow(&text, &rel, &mut out);
        } else if is_dockerfile(&name) {
            dockerfile(&text, &rel, &mut out.images);
        } else if is_compose(&name) {
            compose(&text, &rel, &mut out.images);
        } else {
            runtime_file(&name, &text, &rel, &mut out.runtimes);
        }
    }
    for i in &out.images {
        out.runtimes.extend(image_runtimes(i));
    }
    out.scripts = install_scripts(root, packages);
    out
}

/// Files whose change should trigger a new scan, besides lockfiles.
pub fn is_watched(path: &Path) -> bool {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    is_workflow(&path.to_string_lossy())
        || crate::machine::is_mcp_config(&path.to_string_lossy())
        || is_dockerfile(&name)
        || is_compose(&name)
        || matches!(&*name, ".nvmrc" | ".node-version" | ".python-version" | ".ruby-version" | ".tool-versions")
}

fn is_unreadable(name: &str) -> bool {
    crate::lockfiles::ecosystem(name).is_some_and(|_| !name.starts_with("requirements"))
        || [
            ".min.js", ".min.css", ".map", ".svg", ".snap", ".lock", ".lockb", ".obj", ".mtl", ".stl", ".gltf", ".geojson", ".csv", ".tsv", ".srt",
            ".po", ".pdb", ".dxf",
        ]
        .iter()
        .any(|e| name.ends_with(e))
}

fn is_env(name: &str) -> bool {
    (name == ".env" || name.starts_with(".env.")) && !["example", "sample", "template", "dist"].iter().any(|e| name.ends_with(e))
}

fn in_git(root: &Path, path: &Path) -> bool {
    path.ancestors().skip(1).take_while(|d| d.starts_with(root)).any(|d| d.join(".git").exists())
        || root.ancestors().any(|d| d.join(".git").exists())
}

fn is_workflow(rel: &str) -> bool {
    let yaml = rel.ends_with(".yml") || rel.ends_with(".yaml");
    let rel = format!("/{rel}");
    yaml && (rel.contains("/.github/workflows/") || rel.ends_with("/action.yml") || rel.ends_with("/action.yaml"))
}

fn is_dockerfile(name: &str) -> bool {
    let n = name.to_lowercase();
    matches!(&*n, "dockerfile" | "containerfile") || n.starts_with("dockerfile.") || n.ends_with(".dockerfile")
}

fn is_compose(name: &str) -> bool {
    (name.starts_with("docker-compose") || name.starts_with("compose.") || name == "compose")
        && (name.ends_with(".yml") || name.ends_with(".yaml"))
}

/// Account in the git remote, whose own actions need no pinning advice.
fn owner(root: &Path) -> String {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^\s*url\s*=.*?[:/]([\w.-]+)/[\w.-]+?/?\s*$").unwrap());
    let config = std::fs::read_to_string(root.join(".git/config")).unwrap_or_default();
    RE.captures(&config).map(|c| c[1].to_lowercase()).unwrap_or_default()
}

// ---- secrets

/// (what it is, severity, pattern). Only formats that providers made recognisable, to avoid guessing.
const SECRETS: &[(&str, &str, &str)] = &[
    ("AWS access key", "critical", r"\b(?:AKIA|ASIA)[A-Z2-7]{16}\b"),
    ("GitHub token", "critical", r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})"),
    ("GitLab token", "critical", r"\bglpat-[A-Za-z0-9_-]{20,}"),
    ("Stripe live key", "critical", r"\b[sr]k_live_[A-Za-z0-9]{20,}"),
    ("npm token", "critical", r"\bnpm_[A-Za-z0-9]{36}\b"),
    ("PyPI token", "critical", r"\bpypi-AgEI[A-Za-z0-9_-]{50,}"),
    ("Anthropic API key", "critical", r"\bsk-ant-(?:api|admin)\d\d-[A-Za-z0-9_-]{60,}"),
    ("OpenAI API key", "critical", r"\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{16,}T3BlbkFJ[A-Za-z0-9_-]{16,}"),
    ("Slack token", "critical", r"\bxox[abeoprs]-[A-Za-z0-9-]{20,}"),
    ("SendGrid API key", "critical", r"\bSG\.[A-Za-z0-9_-]{20,24}\.[A-Za-z0-9_-]{39,50}"),
    ("DigitalOcean token", "critical", r"\bdo[opr]_v1_[a-f0-9]{64}\b"),
    ("Hugging Face token", "high", r"\bhf_[A-Za-z0-9]{34,}\b"),
    ("Slack webhook", "high", r"https://hooks\.slack\.com/services/T[A-Z0-9]{6,}/B[A-Z0-9]{6,}/[A-Za-z0-9]{20,}"),
    ("Discord webhook", "high", r"https://(?:\w+\.)?discord(?:app)?\.com/api/webhooks/\d{15,}/[\w-]{50,}"),
    ("Telegram bot token", "high", r"\b\d{8,10}:AA[A-Za-z0-9_-]{32,34}\b"),
    ("Private key", "critical", r"-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----\s*[A-Za-z0-9+/=]{16}"),
    ("Database password", "high", r#"\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?)://[^\s:/@'"`<>${}]+:[^\s@/'"`<>${}]{6,}@[\w.-]+"#),
    // Meant to be public in web apps, but often left unrestricted.
    ("Google API key", "moderate", r"\bAIza[A-Za-z0-9_-]{35}\b"),
];
/// Text that one of the patterns needs. Most files have none, and this check is far cheaper.
const MARKS: &[&str] = &[
    "AKIA", "ASIA", "ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_", "glpat-", "k_live_", "npm_", "pypi-AgEI", "sk-ant-", "T3BlbkFJ",
    "xox", "SG.", "_v1_", "hf_", "hooks.slack.com", "/api/webhooks/", ":AA", "PRIVATE KEY-----", "AIza",
];
const MARKED_URLS: &[&str] = &["postgres", "mysql://", "mariadb://", "mongodb", "redis", "amqp"];

fn may_hold_secret(text: &str) -> bool {
    MARKS.iter().any(|m| text.contains(m)) || (text.contains("://") && MARKED_URLS.iter().any(|m| text.contains(m)))
}

static SECRET_SET: LazyLock<RegexSet> = LazyLock::new(|| RegexSet::new(SECRETS.iter().map(|s| s.2)).unwrap());
static SECRET_RE: LazyLock<Vec<Regex>> = LazyLock::new(|| SECRETS.iter().map(|s| Regex::new(s.2).unwrap()).collect());

pub(crate) fn secrets(text: &str, rel: &str, out: &mut Vec<Secret>) {
    if !may_hold_secret(text) {
        return;
    }
    let mut seen = HashSet::new();
    for i in SECRET_SET.matches(text) {
        for m in SECRET_RE[i].find_iter(text) {
            let value = m.as_str();
            if is_placeholder(value, SECRETS[i].0) {
                continue;
            }
            let fingerprint = fingerprint(value);
            if !seen.insert(fingerprint.clone()) {
                continue;
            }
            let hint = match SECRETS[i].0 {
                "Private key" => String::new(),
                "Database password" => value.split("://").next().unwrap_or_default().to_string() + "://…@" + value.rsplit('@').next().unwrap_or_default(),
                "Slack webhook" | "Discord webhook" => String::new(),
                "Telegram bot token" => String::new(),
                _ => format!("{}…", &value[..value.len().min(7)]),
            };
            let example = rel.to_lowercase().contains("example") || rel.ends_with(".md");
            out.push(Secret { rule: SECRETS[i].0.into(), hint, fingerprint, path: rel.into(), line: line_of(text, m.start()), test: is_test(rel) || example });
        }
    }
}

fn is_placeholder(value: &str, rule: &str) -> bool {
    let l = value.to_lowercase();
    if rule == "Database password" {
        let host = l.rsplit('@').next().unwrap_or_default();
        let pass = l.rsplit_once('@').and_then(|(a, _)| a.rsplit(':').next()).unwrap_or_default();
        // Development databases and compose service names are not reachable from outside.
        return !host.contains('.') || host.starts_with("127.") || host.contains("example.")
            || ["password", "passwd", "secret", "changeme", "postgres", "example", "your", "xxx"].iter().any(|w| pass.contains(w));
    }
    let distinct = value.chars().collect::<HashSet<_>>().len();
    ["example", "xxxx", "your_", "your-", "placeholder", "redacted", "dummy", "abcdef", "123456789"].iter().any(|w| l.contains(w))
        || distinct < 10
}

/// FNV-1a. These values have far too much entropy to be guessed back from 64 bits.
fn fingerprint(s: &str) -> String {
    let h = s.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3));
    format!("{h:016x}")
}

fn line_of(text: &str, at: usize) -> usize {
    text[..at].bytes().filter(|b| *b == b'\n').count() + 1
}

// ---- workflows

static USES: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"^\s*(?:-\s*)?uses:\s*['"]?([\w.-]+/[\w.-]+)(?:/[^@\s'"]+)?@([\w./+-]+)['"]?\s*(?:#\s*(.*))?$"#).unwrap());
static SETUP: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"^\s*(node|python|ruby|php|go)-version:\s*['"]?v?(\d+(?:\.\d+)*)(?:\.x)?['"]?\s*(?:#.*)?$"#).unwrap());
static VERSION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\bv?(\d+(?:\.\d+)*)\b").unwrap());

pub fn is_commit(reference: &str) -> bool {
    reference.len() >= 40 && reference.chars().all(|c| c.is_ascii_hexdigit())
}

fn is_release_tag(reference: &str) -> bool {
    reference.trim_start_matches('v').starts_with(|c: char| c.is_ascii_digit())
}

fn workflow(text: &str, rel: &str, out: &mut Threats) {
    for (i, line) in text.lines().enumerate() {
        if let Some(c) = USES.captures(line) {
            let reference = c[2].to_string();
            let version = if is_commit(&reference) {
                c.get(3).and_then(|m| VERSION.captures(m.as_str())).map(|v| v[1].to_string())
            } else {
                is_release_tag(&reference).then(|| reference.clone())
            };
            out.actions.push(ActionUse { name: c[1].to_string(), reference, version, path: rel.into(), line: i + 1 });
        } else if let Some(c) = SETUP.captures(line) {
            let product = if &c[1] == "node" { "nodejs" } else { &c[1] };
            out.runtimes.push(Runtime { product: product.into(), version: c[2].into(), path: rel.into(), line: i + 1 });
        } else if let Some(image) = line.trim().strip_prefix("image:").map(clean_yaml).filter(|i| is_image(i)) {
            out.images.push(ImageUse { image, path: rel.into(), line: i + 1 });
        }
    }
}

/// Actions with a known version, in the shape the vulnerability check works with.
pub fn as_packages(t: &Threats) -> Vec<Installed> {
    let mut seen = HashSet::new();
    t.actions
        .iter()
        .filter_map(|a| Some((a, a.version.clone()?)))
        .filter(|(a, v)| seen.insert((a.name.clone(), v.clone(), a.path.clone())))
        .map(|(a, version)| Installed {
            ecosystem: intel::ACTIONS.into(),
            name: a.name.clone(),
            version,
            direct: true,
            dev: false,
            lockfile: a.path.clone(),
            via: vec![],
        })
        .collect()
}

// ---- containers

fn clean_yaml(s: &str) -> String {
    s.split(" #").next().unwrap_or_default().trim().trim_matches(['"', '\'']).to_string()
}

/// Also keeps anything odd away from the command line of the image scanner.
pub fn is_image(s: &str) -> bool {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[a-z0-9][a-z0-9._/-]*(?::\d+/[a-z0-9._/-]+)?(?::[\w][\w.-]*)?(?:@sha256:[a-f0-9]{64})?$").unwrap());
    // `localhost/` images are built on this machine and exist nowhere else.
    s != "scratch" && !s.starts_with("localhost/") && RE.is_match(s)
}

fn dockerfile(text: &str, rel: &str, out: &mut Vec<ImageUse>) {
    let mut args: HashMap<String, String> = HashMap::new();
    let mut stages: HashSet<String> = HashSet::new();
    for (i, line) in text.lines().enumerate() {
        let mut words = line.split_whitespace();
        match words.next().map(str::to_uppercase).as_deref() {
            Some("ARG") => {
                if let Some((k, v)) = words.next().and_then(|w| w.split_once('=')) {
                    args.insert(k.into(), v.trim_matches(['"', '\'']).into());
                }
            }
            Some("FROM") => {
                let rest: Vec<&str> = words.filter(|w| !w.starts_with("--")).collect();
                let mut image = rest.first().unwrap_or(&"").to_string();
                for (k, v) in &args {
                    image = image.replace(&format!("${{{k}}}"), v).replace(&format!("${k}"), v);
                }
                let known = stages.contains(&image.to_lowercase());
                if let [_, as_, name, ..] = rest[..] && as_.eq_ignore_ascii_case("as") {
                    stages.insert(name.to_lowercase());
                }
                if !known && is_image(&image) {
                    out.push(ImageUse { image, path: rel.into(), line: i + 1 });
                }
            }
            _ => {}
        }
    }
}

fn compose(text: &str, rel: &str, out: &mut Vec<ImageUse>) {
    static DEFAULT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\$\{\w+:?-([^}]*)\}").unwrap());
    for (i, line) in text.lines().enumerate() {
        if let Some(v) = line.trim().strip_prefix("image:") {
            let image = DEFAULT.replace_all(&clean_yaml(v), "$1").into_owned();
            if is_image(&image) {
                out.push(ImageUse { image, path: rel.into(), line: i + 1 });
            }
        }
    }
}

/// (name without registry defaults, tag)
fn split_image(image: &str) -> (&str, &str) {
    let bare = image.split('@').next().unwrap_or(image);
    let bare = bare.trim_start_matches("docker.io/").trim_start_matches("library/");
    match bare.rsplit_once(':') {
        Some((n, t)) if !t.contains('/') => (n, t),
        _ => (bare, ""),
    }
}

/// The tag moves, so the same file can build something else tomorrow.
fn is_floating(image: &str) -> bool {
    !image.contains("@sha256:") && matches!(split_image(image).1, "" | "latest")
}

fn image_runtimes(i: &ImageUse) -> Vec<Runtime> {
    let (name, tag) = split_image(&i.image);
    let product = match name {
        "node" => "nodejs",
        "golang" => "go",
        "postgres" => "postgresql",
        "mongo" => "mongodb",
        "alpine" => "alpine-linux",
        "python" | "ruby" | "php" | "debian" | "ubuntu" | "redis" | "nginx" | "mysql" | "mariadb" | "rabbitmq" | "elasticsearch" => name,
        _ => "",
    };
    let mut out = vec![];
    let mut add = |product: &str, version: &str| {
        out.push(Runtime { product: product.into(), version: version.into(), path: i.path.clone(), line: i.line })
    };
    for (n, part) in tag.split('-').enumerate() {
        if n == 0 && !product.is_empty() && part.starts_with(|c: char| c.is_ascii_digit()) {
            add(product, part);
        } else if let Some(v) = part.strip_prefix("alpine").filter(|v| !v.is_empty()) {
            add("alpine-linux", v);
        } else if matches!(part, "jessie" | "stretch" | "buster" | "bullseye" | "bookworm" | "trixie") {
            add("debian", part);
        } else if matches!(part, "xenial" | "bionic" | "focal" | "jammy" | "noble") {
            add("ubuntu", part);
        }
    }
    out
}

// ---- language versions

fn runtime_file(name: &str, text: &str, rel: &str, out: &mut Vec<Runtime>) {
    let mut add = |product: &str, version: &str, line: usize| {
        let v = version.trim().trim_start_matches('v').trim_start_matches("python-").trim_start_matches("ruby-");
        if v.starts_with(|c: char| c.is_ascii_digit()) || v.starts_with("lts/") {
            out.push(Runtime { product: product.into(), version: v.into(), path: rel.into(), line });
        }
    };
    let first = text.lines().map(str::trim).find(|l| !l.is_empty() && !l.starts_with('#')).unwrap_or_default();
    match name {
        ".nvmrc" | ".node-version" => add("nodejs", first, 1),
        ".python-version" | "runtime.txt" => add("python", first, 1),
        ".ruby-version" => add("ruby", first, 1),
        ".tool-versions" => {
            for (i, l) in text.lines().enumerate() {
                let mut w = l.split_whitespace();
                let product = match w.next() {
                    Some("nodejs" | "node") => "nodejs",
                    Some("golang" | "go") => "go",
                    Some(p @ ("python" | "ruby" | "php")) => p,
                    _ => continue,
                };
                add(product, w.next().unwrap_or_default(), i + 1);
            }
        }
        "go.mod" => {
            for (i, l) in text.lines().enumerate() {
                if let Some(v) = l.trim().strip_prefix("toolchain go") {
                    add("go", v, i + 1);
                }
            }
        }
        "package.json" => {
            // `>=18` only names a minimum; take versions that pin one release line.
            let v: Value = serde_json::from_str(text).unwrap_or_default();
            let node = v["engines"]["node"].as_str().unwrap_or_default();
            let pinned = node.trim_start_matches(['^', '~', '=', 'v']).trim_end_matches(".x");
            if pinned.split('.').all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit())) {
                let line = text.find("\"engines\"").map_or(1, |at| line_of(text, at));
                add("nodejs", pinned, line);
            }
        }
        _ => {}
    }
}

/// Frameworks whose support status is worth knowing: (ecosystem, package, product)
const FRAMEWORKS: &[(&str, &str, &str)] = &[
    ("npm", "next", "nextjs"),
    ("npm", "react", "react"),
    ("npm", "vue", "vue"),
    ("npm", "nuxt", "nuxt"),
    ("npm", "@angular/core", "angular"),
    ("npm", "electron", "electron"),
    ("npm", "express", "express"),
    ("npm", "svelte", "svelte"),
    ("PyPI", "django", "django"),
    ("Packagist", "laravel/framework", "laravel"),
    ("Packagist", "symfony/framework-bundle", "symfony"),
    ("RubyGems", "rails", "rails"),
];
const RUNTIMES: &[(&str, &str)] = &[
    ("nodejs", "Node.js"), ("python", "Python"), ("ruby", "Ruby"), ("php", "PHP"), ("go", "Go"), ("debian", "Debian"),
    ("ubuntu", "Ubuntu"), ("alpine-linux", "Alpine Linux"), ("postgresql", "PostgreSQL"), ("redis", "Redis"),
    ("nginx", "nginx"), ("mysql", "MySQL"), ("mariadb", "MariaDB"), ("mongodb", "MongoDB"), ("rabbitmq", "RabbitMQ"),
    ("elasticsearch", "Elasticsearch"), ("nextjs", "Next.js"), ("react", "React"), ("vue", "Vue"), ("nuxt", "Nuxt"),
    ("angular", "Angular"), ("electron", "Electron"), ("express", "Express"), ("svelte", "Svelte"), ("django", "Django"),
    ("laravel", "Laravel"), ("symfony", "Symfony"), ("rails", "Rails"),
];

/// Loads the support dates of every product we know, so the request says nothing about the code.
pub async fn cycles(c: &reqwest::Client) -> (HashMap<String, Vec<Cycle>>, usize) {
    use futures::{StreamExt, stream};
    let results: Vec<(String, intel::Res<Value>)> = stream::iter(RUNTIMES.iter().map(|r| r.0.to_string()).collect::<Vec<_>>())
        .map(|id| async move {
            let url = format!("https://endoflife.date/api/{id}.json");
            (id, intel::get_json(c.get(url)).await)
        })
        .buffer_unordered(6)
        .collect()
        .await;
    let failed = results.iter().filter(|r| r.1.is_err()).count();
    let map = results.into_iter().filter_map(|(id, v)| Some((id, parse_cycles(&v.ok()?)))).collect();
    (map, failed)
}

fn parse_cycles(v: &Value) -> Vec<Cycle> {
    let text = |v: &Value| v.as_str().map(str::to_string).unwrap_or_default();
    v.as_array()
        .into_iter()
        .flatten()
        .map(|c| Cycle {
            cycle: text(&c["cycle"]),
            codename: text(&c["codename"]).split_whitespace().next().unwrap_or_default().to_lowercase(),
            eol: if c["eol"] == true { "past".into() } else { text(&c["eol"]) },
            latest: text(&c["latest"]),
        })
        .collect()
}

fn cycle_of<'a>(cycles: &'a [Cycle], version: &str) -> Option<&'a Cycle> {
    let v = version.trim_start_matches("lts/").to_lowercase();
    cycles
        .iter()
        .filter(|c| v == c.cycle || v.starts_with(&format!("{}.", c.cycle)) || (!c.codename.is_empty() && v == c.codename))
        .max_by_key(|c| c.cycle.len())
}

// ---- install scripts

/// npm packages that run code while they are installed, from the lockfile or the installed copy.
fn install_scripts(root: &Path, packages: &[Installed]) -> Vec<Script> {
    let mut by_lock: BTreeMap<&str, Vec<&Installed>> = BTreeMap::new();
    for p in packages.iter().filter(|p| p.ecosystem == "npm") {
        by_lock.entry(&p.lockfile).or_default().push(p);
    }
    let mut out = vec![];
    for (lock, list) in by_lock {
        let dir = root.join(lock).parent().unwrap_or(root).to_path_buf();
        let flagged = flagged_in_lockfile(&root.join(lock));
        let store = pnpm_store(&dir);
        for p in list {
            let id = format!("{}@{}", p.name, p.version);
            let installed = store.get(&id).map(|d| d.join(&p.name)).unwrap_or_else(|| dir.join("node_modules").join(&p.name));
            let command = script_of(&installed, &p.version);
            if command.is_some() || flagged.contains(&id) {
                out.push(Script { name: p.name.clone(), version: p.version.clone(), command: command.unwrap_or_default(), lockfile: lock.into() });
            }
        }
    }
    out
}

fn flagged_in_lockfile(lock: &Path) -> HashSet<String> {
    if !matches!(lock.file_name().and_then(|n| n.to_str()), Some("package-lock.json" | "npm-shrinkwrap.json")) {
        return HashSet::new();
    }
    flagged_in_text(&std::fs::read_to_string(lock).unwrap_or_default())
}

/// `name@version` of every package an npm lockfile marks as running a script on install.
pub fn flagged_in_text(text: &str) -> HashSet<String> {
    let v: Value = serde_json::from_str(text).unwrap_or_default();
    let packages = v["packages"].as_object().into_iter().flatten();
    packages
        .filter(|(_, p)| p["hasInstallScript"] == true)
        .filter_map(|(k, p)| Some(format!("{}@{}", p["name"].as_str().or(k.rsplit("node_modules/").next())?, p["version"].as_str()?)))
        .collect()
}

/// `name@version` -> folder that holds it in pnpm's virtual store
fn pnpm_store(dir: &Path) -> HashMap<String, PathBuf> {
    let store = dir.join("node_modules/.pnpm");
    std::fs::read_dir(store)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let at = name.get(1..)?.find('@')? + 1;
            let version = name[at + 1..].split(['_', '(']).next()?;
            Some((format!("{}@{version}", name[..at].replace('+', "/")), e.path().join("node_modules")))
        })
        .collect()
}

fn script_of(dir: &Path, version: &str) -> Option<String> {
    let v: Value = serde_json::from_slice(&std::fs::read(dir.join("package.json")).ok()?).ok()?;
    if v["version"] != version {
        return None;
    }
    let scripts = &v["scripts"];
    ["preinstall", "install", "postinstall"]
        .iter()
        .find_map(|s| scripts[*s].as_str().filter(|c| !c.is_empty()))
        .map(|c| c.chars().take(160).collect())
        .or_else(|| dir.join("binding.gyp").exists().then(|| "node-gyp rebuild".into()))
}

// ---------------------------------------------------------------- what the UI shows

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Risk {
    /// `<folder>|risk|<id>`, which is also its key for dismissals
    pub key: String,
    pub id: String,
    pub folder_id: String,
    /// secret | action | release | eol | script | mcp | credential | extension | exposure
    pub kind: &'static str,
    /// critical | high | moderate | low | note
    pub severity: &'static str,
    pub title: String,
    pub detail: String,
    pub advice: String,
    pub places: Vec<Place>,
    pub url: String,
    /// The reason it was set aside, while that holds.
    pub dismissed: Option<String>,
    /// When to look at a dismissed risk again.
    pub review: Option<i64>,
    /// Why an earlier dismissal no longer holds.
    pub reopened: Option<String>,
    /// The app can make this change itself.
    pub fixable: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Place {
    pub path: String,
    pub line: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageRow {
    key: String,
    folder_id: String,
    image: String,
    floating: bool,
    places: Vec<Place>,
    /// Sentences about parts that lost support.
    notes: Vec<String>,
    scan: Option<ImageScan>,
}

pub fn rank(severity: &str) -> u8 {
    match severity {
        "critical" => 0,
        "high" => 1,
        "moderate" => 2,
        "low" => 3,
        _ => 4,
    }
}

pub fn risks(s: &State) -> Vec<Risk> {
    let mut out = vec![];
    let machine = s.machine_folder();
    let today = now();
    for f in s.folders.iter().chain(machine.as_ref()) {
        let t = &f.scan.threats;
        let mut add = |kind: &'static str, id: String, severity: &'static str, title: String, detail: String, advice: String, places: Vec<Place>, url: String| {
            let id = format!("{kind}:{id}");
            let key = format!("{}|risk|{id}", f.id);
            let v = crate::triage::judge(s.dismissed.get(&key), today, None);
            let (dismissed, review, reopened) = (v.dismissed, v.review, v.reopened);
            out.push(Risk { key, id, folder_id: f.id.clone(), kind, severity, title, detail, advice, places, url, dismissed, review, reopened, fixable: kind == "action" });
        };

        if f.id == MACHINE {
            machine_risks(&s.machine, &s.listings, &mut add);
        }
        for m in &t.mcp {
            mcp_risks(m, false, &mut add);
        }
        exposure_risks(s, f, &mut add);
        crate::health::risks(s, f, &mut add);

        // Secrets, one entry per secret however often it appears.
        let mut secrets: BTreeMap<&str, Vec<&Secret>> = BTreeMap::new();
        for x in &t.secrets {
            secrets.entry(&x.fingerprint).or_default().push(x);
        }
        for (fp, uses) in secrets {
            let x = uses[0];
            let base = SECRETS.iter().find(|r| r.0 == x.rule).map_or("high", |r| r.1);
            let only_tests = uses.iter().all(|u| u.test);
            let hint = if x.hint.is_empty() { String::new() } else { format!(" ({})", x.hint) };
            add(
                "secret",
                fp.into(),
                if only_tests { "low" } else { base },
                format!("{} in {}", x.rule, x.path.rsplit('/').next().unwrap_or(&x.path)),
                format!(
                    "A value that looks like a {}{hint} is in a file that git does not ignore{}.",
                    lower_first(&x.rule),
                    if only_tests { ", in a test or example" } else { "" }
                ),
                "If it is real, revoke it at the provider first, then move it out of the code. Deleting the line is not enough: it stays in the git history.".into(),
                uses.iter().map(|u| Place { path: u.path.clone(), line: u.line }).collect(),
                String::new(),
            );
        }

        // Actions that someone else can change under you.
        let mut actions: BTreeMap<(&str, &str), Vec<Place>> = BTreeMap::new();
        for a in t.actions.iter().filter(|a| !is_commit(&a.reference)) {
            let org = a.name.split('/').next().unwrap_or_default().to_lowercase();
            // GitHub's own actions come with the platform you already trust to run the workflow.
            if org != t.owner && !matches!(&*org, "actions" | "github") {
                actions.entry((&a.name, &a.reference)).or_default().push(Place { path: a.path.clone(), line: a.line });
            }
        }
        for ((name, reference), places) in actions {
            let tag = is_release_tag(reference);
            add(
                "action",
                format!("{name}@{reference}"),
                if tag { "low" } else { "moderate" },
                format!("{name}@{reference} is not pinned"),
                format!(
                    "This action follows {}, so whoever controls it can change the code that runs in your workflow, with access to its secrets.",
                    if tag { "a tag that can be moved" } else { "a branch" }
                ),
                "Pin it to the full commit id. Dependabot and Renovate can keep pinned actions up to date.".into(),
                places,
                format!("https://github.com/{name}"),
            );
        }

        let scripts: HashMap<(&str, &str), &Script> = t.scripts.iter().map(|x| ((&*x.name, &*x.version), x)).collect();
        let mut seen = HashSet::new();
        for p in &f.scan.packages {
            let Some(at) = s.releases.get(&pkg_key(&p.ecosystem, &p.name, &p.version)) else { continue };
            let age = now() - at;
            if age > FRESH_DAYS * 86_400 || !seen.insert((&p.ecosystem, &p.name, &p.version)) {
                continue;
            }
            let script = scripts.get(&(&*p.name, &*p.version));
            let days = age.max(0) / 86_400;
            let when = match days {
                0 => "less than a day ago".to_string(),
                1 => "1 day ago".to_string(),
                n => format!("{n} days ago"),
            };
            add(
                "release",
                format!("{}|{}@{}", p.ecosystem, p.name, p.version),
                if script.is_some() { "high" } else { "low" },
                format!("{} {} is very new", p.name, p.version),
                format!(
                    "Released {when}{}. Malicious releases are usually discovered within days, so this version has had little scrutiny.",
                    if script.is_some() { ", and it runs a script when it is installed" } else { "" }
                ),
                "If you don't need it yet, stay on the previous version for a week. Otherwise check the release notes and the publisher.".into(),
                vec![Place { path: p.lockfile.clone(), line: 0 }],
                registry_url(&p.ecosystem, &p.name, &p.version),
            );
        }

        let mut ended: BTreeMap<(String, String), (Vec<Place>, &Cycle)> = BTreeMap::new();
        let frameworks = f.scan.packages.iter().filter(|p| p.direct).filter_map(|p| {
            let product = FRAMEWORKS.iter().find(|x| x.0 == p.ecosystem && x.1 == p.name)?.2;
            Some(Runtime { product: product.into(), version: p.version.clone(), path: p.lockfile.clone(), line: 0 })
        });
        for r in t.runtimes.iter().cloned().chain(frameworks) {
            let Some(c) = s.cycles.get(&r.product).and_then(|c| cycle_of(c, &r.version)) else { continue };
            if support(c).is_some() {
                let e = ended.entry((r.product, c.cycle.clone())).or_insert((vec![], c));
                let place = Place { path: r.path, line: r.line };
                if !e.0.contains(&place) {
                    e.0.push(place);
                }
            }
        }
        for ((product, cycle), (places, c)) in ended {
            let (over, when) = support(c).unwrap();
            let label = label(&product);
            let newest = s.cycles[&product].iter().find(|c| support(c).is_none()).map(|c| c.cycle.clone());
            add(
                "eol",
                format!("{product}@{cycle}"),
                if over { "moderate" } else { "low" },
                format!("{label} {cycle} {}", if over { "no longer gets security fixes" } else { "loses support soon" }),
                format!("Support {} {when}. New vulnerabilities found after that stay open.", if over { "ended" } else { "ends" }),
                newest.map_or("Move to a supported version.".into(), |n| format!("Move to a supported version. The newest is {n}.")),
                places,
                format!("https://endoflife.date/{product}"),
            );
        }

        let mut by_script: BTreeMap<(&str, &str), Vec<&Script>> = BTreeMap::new();
        for x in &t.scripts {
            by_script.entry((&x.name, &x.version)).or_default().push(x);
        }
        for ((name, version), uses) in by_script {
            let pnpm = uses.iter().all(|u| u.lockfile.ends_with("pnpm-lock.yaml"));
            let command = uses.iter().map(|u| u.command.as_str()).find(|c| !c.is_empty()).unwrap_or_default();
            add(
                "script",
                format!("{name}@{version}"),
                "note",
                format!("{name} {version} runs a script on install"),
                format!(
                    "{}{}",
                    if command.is_empty() { "The lockfile marks this package as having an install script.".into() } else { format!("It runs: {command}") },
                    if pnpm { " pnpm 10 and later only run it if you allowed it." } else { "" }
                ),
                "Common for packages with native code. If you don't recognise it, find out why it needs this, or install with --ignore-scripts.".into(),
                uses.iter().map(|u| Place { path: u.lockfile.clone(), line: 0 }).collect(),
                registry_url("npm", name, version),
            );
        }
    }
    out.sort_by(|a, b| (a.dismissed.is_some(), rank(a.severity), a.kind, &a.title).cmp(&(b.dismissed.is_some(), rank(b.severity), b.kind, &b.title)));
    out
}

type Add<'a> = dyn FnMut(&'static str, String, &'static str, String, String, String, Vec<Place>, String) + 'a;

fn severity(s: &str) -> &'static str {
    match s {
        "critical" => "critical",
        "high" => "high",
        "moderate" => "moderate",
        "low" => "low",
        _ => "note",
    }
}

fn ago_days(at: i64) -> String {
    match (now() - at).max(0) / 86_400 {
        0 => "less than a day ago".into(),
        1 => "1 day ago".into(),
        n => format!("{n} days ago"),
    }
}

fn date(at: i64) -> String {
    chrono::DateTime::from_timestamp(at, 0).map(|d| d.with_timezone(&chrono::Local).format("%-d %B %Y").to_string()).unwrap_or_default()
}

/// Credentials in plain files, editor extensions that just arrived and the MCP servers of AI tools.
fn machine_risks(m: &Machine, listings: &HashMap<String, Listing>, add: &mut Add) {
    for c in &m.credentials {
        let advice = match c.kind.as_str() {
            "npm token" => "Log in only when you publish (npm login, then npm logout), or use a granular token with an expiry date. Worms that spread through npm look for exactly this token.",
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
        let store = crate::marketplace::label(crate::marketplace::source(&e.editor));
        let listing = listings.get(&crate::marketplace::key(&e.editor, &e.id.to_lowercase()));
        if listing.is_some_and(|l| !l.found) {
            add(
                "extension",
                format!("{}|{}|unlisted", e.editor, e.id),
                "moderate",
                format!("{} is not in the {store}", e.id),
                format!("{} has it installed, but the {store} does not list it. Marketplaces take malicious extensions down; an extension installed from a file is not listed either.", e.editor),
                "If you did not install it from a file on purpose, uninstall it and check what it could reach: extensions run with all your rights.".into(),
                place,
                String::new(),
            );
            continue;
        }
        let little = listing.filter(|l| !l.verified && l.installs < crate::marketplace::FEW_INSTALLS);
        let known = little.map(|l| format!(" Its publisher is not verified, and the {store} counts {} installs.", l.installs)).unwrap_or_default();
        if e.installed > now() - FRESH_DAYS * 86_400 {
            add(
                "extension",
                format!("{}|{}@{}", e.editor, e.id, e.version),
                if little.is_some() { "moderate" } else { "low" },
                format!("{} {} is new in {}", e.id, e.version, e.editor),
                format!("It arrived {}. Extensions run with all your rights, and malicious updates are usually found within days.{known}", ago_days(e.installed)),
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

/// `machine` is false for project files, whose keys the secret scan already reports.
fn mcp_risks(m: &McpServer, machine: bool, add: &mut Add) {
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
            if image { "Pin the image to its digest (image@sha256:…) and update it on purpose." } else { "Pin an exact version, such as name@1.2.3, and update it on purpose." }.into(),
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

/// Malicious versions that the lockfiles held earlier and no longer do. Present ones are package findings.
fn exposure_risks(s: &State, f: &Folder, add: &mut Add) {
    let mut seen = HashSet::new();
    for a in s.advisories.iter().filter(|a| a.kind == "malware") {
        for p in &a.packages {
            for span in crate::history::past(s, &f.id, &p.ecosystem, &p.name, &p.range) {
                if !seen.insert((a.id.clone(), span.version.clone(), span.lockfile.clone())) {
                    continue;
                }
                add(
                    "exposure",
                    format!("{}|{}@{}|{}", a.id, p.name, span.version, span.lockfile),
                    "critical",
                    format!("{} {} was in {} earlier", p.name, span.version, span.lockfile),
                    format!(
                        "GitHub reports this version as malicious. It was in the lockfile from {} to {}{}. It is gone now, but whatever installed it then may have run it.",
                        date(span.from),
                        date(span.until),
                        if span.script { ", and it runs a script when it is installed" } else { "" }
                    ),
                    "Find the computers and CI runners that installed dependencies in that time. Treat them as compromised: replace the npm, GitHub, cloud and SSH credentials they could read.".into(),
                    vec![Place { path: span.lockfile.clone(), line: 0 }],
                    a.url.clone(),
                );
            }
        }
    }
    // OSV's reports cover more registries than GitHub's list and stay findable after it scrolls past them.
    for (key, ids) in &s.past_matches {
        let mut parts = key.splitn(3, '|');
        let (Some(eco), Some(name), Some(version)) = (parts.next(), parts.next(), parts.next()) else { continue };
        for id in ids {
            let Some(v) = s.past_vulns.get(id) else { continue };
            let known = std::iter::once(&v.id).chain(&v.aliases);
            for span in crate::history::ended(s, &f.id, eco, name, version) {
                if known.clone().any(|i| seen.contains(&(i.clone(), span.version.clone(), span.lockfile.clone()))) {
                    continue;
                }
                seen.insert((v.id.clone(), span.version.clone(), span.lockfile.clone()));
                add(
                    "exposure",
                    format!("{}|{name}@{}|{}", v.id, span.version, span.lockfile),
                    "critical",
                    format!("{name} {} was in {} earlier", span.version, span.lockfile),
                    format!(
                        "OSV reports this version as malicious. It was in the lockfile from {} to {}{}. It is gone now, but whatever installed it then may have run it.",
                        date(span.from),
                        date(span.until),
                        if span.script { ", and it runs a script when it is installed" } else { "" }
                    ),
                    "Find the computers and CI runners that installed dependencies in that time. Treat them as compromised: replace the npm, GitHub, cloud and SSH credentials they could read.".into(),
                    vec![Place { path: span.lockfile.clone(), line: 0 }],
                    format!("https://osv.dev/vulnerability/{}", v.id),
                );
            }
        }
    }
}

pub fn images(s: &State) -> Vec<ImageRow> {
    let mut out = vec![];
    for f in &s.folders {
        let mut by_image: BTreeMap<&str, Vec<Place>> = BTreeMap::new();
        for i in &f.scan.threats.images {
            by_image.entry(&i.image).or_default().push(Place { path: i.path.clone(), line: i.line });
        }
        for (image, places) in by_image {
            let use_ = ImageUse { image: image.into(), ..Default::default() };
            let notes = image_runtimes(&use_)
                .iter()
                .filter_map(|r| {
                    let c = cycle_of(s.cycles.get(&r.product)?, &r.version)?;
                    let (over, when) = support(c)?;
                    Some(format!("{} {}: support {} {when}", label(&r.product), c.cycle, if over { "ended" } else { "ends" }))
                })
                .collect();
            out.push(ImageRow {
                key: format!("{}|{image}", f.id),
                folder_id: f.id.clone(),
                image: image.into(),
                floating: is_floating(image),
                places,
                notes,
                scan: s.image_scans.get(image).cloned(),
            });
        }
    }
    out
}

/// (already over, when) if support ended or ends soon
fn support(c: &Cycle) -> Option<(bool, String)> {
    if c.eol == "past" {
        return Some((true, "some time ago".into()));
    }
    let end = chrono::NaiveDate::parse_from_str(&c.eol, "%Y-%m-%d").ok()?;
    let today = chrono::Local::now().date_naive();
    (end < today + chrono::Duration::days(EOL_NOTICE_DAYS)).then(|| (end < today, format!("on {}", end.format("%-d %B %Y"))))
}

fn label(product: &str) -> &str {
    RUNTIMES.iter().find(|r| r.0 == product).map_or(product, |r| r.1)
}

fn lower_first(s: &str) -> String {
    // Keeps names such as AWS and npm as they are.
    match s.split_whitespace().next() {
        Some("Private" | "Database") => s[..1].to_lowercase() + &s[1..],
        _ => s.into(),
    }
}

/// A package's page at its registry, at a version when one is given.
pub fn registry_url(ecosystem: &str, name: &str, version: &str) -> String {
    let at = |sep: &str, end: &str| if version.is_empty() { String::new() } else { format!("{sep}{version}{end}") };
    match ecosystem {
        "npm" => format!("https://www.npmjs.com/package/{name}{}", at("/v/", "")),
        "PyPI" => format!("https://pypi.org/project/{}/{}", py_name(name), at("", "/")),
        "crates.io" => format!("https://crates.io/crates/{name}{}", at("/", "")),
        _ => String::new(),
    }
}

/// Drops advisories of actions that don't concern the version in use, because OSV can't tell.
pub fn filter_actions(s: &mut State) {
    let prefix = format!("{}|", intel::ACTIONS);
    let vulns = &s.vulns;
    for (key, ids) in s.matches.iter_mut().filter(|(k, _)| k.starts_with(&prefix)) {
        if let [eco, name, version] = key.splitn(3, '|').collect::<Vec<_>>()[..] {
            ids.retain(|id| vulns.get(id).is_some_and(|v| v.affects(eco, name, version)));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Put together at run time, so that this file does not trip secret scanners itself.
    fn fake(prefix: &str, n: usize) -> String {
        let pool: Vec<char> = "q7Zk2Wm9Xb4Tn8Rv3Lc6Yd5Hf1Gj0PsAeUo".chars().collect();
        prefix.to_string() + &(0..n).map(|i| pool[(i * 8 + 3) % pool.len()]).collect::<String>()
    }

    fn found(text: &str, rel: &str) -> Vec<Secret> {
        let mut out = vec![];
        secrets(text, rel, &mut out);
        out
    }

    #[test]
    fn reports_this_computer_and_past_exposures() {
        let ext = |id: &str, age: i64| Extension { id: id.into(), version: "1.0.0".into(), editor: "Cursor".into(), path: format!("~/.cursor/extensions/{id}"), installed: now() - age };
        let machine = Machine {
            scanned: 1,
            credentials: vec![Credential { kind: "npm token".into(), severity: "high".into(), path: "~/.npmrc".into(), line: 2 }],
            extensions: vec![ext("acme.tool", 3600), ext("old.one", 30 * 86_400)],
            mcp: vec![McpServer { name: "fs".into(), path: "~/.cursor/mcp.json".into(), launcher: "npx".into(), package: "@x/fs".into(), secrets: vec!["GitHub token".into()], ..Default::default() }],
            ..Default::default()
        };
        let mut s = State { machine, ..Default::default() };
        let remote = McpServer { name: "remote".into(), path: ".mcp.json".into(), url: "http://mcp.example.com".into(), secrets: vec!["x".into()], ..Default::default() };
        let threats = Threats { mcp: vec![remote], ..Default::default() };
        s.folders.push(Folder { id: "f".into(), scan: Scan { threats, ..Default::default() }, ..Default::default() });
        let span = Span { version: "1.0.0".into(), lockfile: "package-lock.json".into(), from: 100, until: 200, script: true };
        s.history.insert("f".into(), History { spans: [("npm|evil".to_string(), vec![span])].into(), ..Default::default() });
        let package = AdvisoryPackage { ecosystem: "npm".into(), name: "evil".into(), range: ">= 0".into(), fixed: None };
        s.advisories.push(Advisory { id: "GHSA-m".into(), kind: "malware".into(), url: "u".into(), packages: vec![package], ..Default::default() });

        let found = risks(&s);
        let short: Vec<_> = found.iter().map(|x| (x.folder_id.as_str(), x.kind, x.severity)).collect();
        assert_eq!(
            short,
            [
                ("f", "exposure", "critical"),
                (MACHINE, "credential", "high"),
                (MACHINE, "mcp", "moderate"),
                ("f", "mcp", "moderate"),
                (MACHINE, "extension", "low"),
                (MACHINE, "mcp", "low"),
            ]
        );
        assert!(found[0].detail.contains("runs a script when it is installed"));
        assert_eq!(found[0].title, "evil 1.0.0 was in package-lock.json earlier");

        // A dismissal ends at its review date.
        s.dismissed.insert(found[0].key.clone(), crate::triage::dismissal("accepted", "Accepted risk", 1, now() - 2 * 86_400, None));
        let again = risks(&s);
        assert_eq!((again[0].dismissed.as_deref(), again[0].reopened.is_some()), (None, true));

        s.settings.machine = false;
        assert!(risks(&s).iter().all(|r| r.folder_id == "f"));
    }

    #[test]
    fn reports_removed_versions_that_osv_calls_malicious() {
        let mut s = State::default();
        s.folders.push(Folder { id: "f".into(), ..Default::default() });
        let span = |v: &str| Span { version: v.into(), lockfile: "requirements.txt".into(), from: 100, until: 200, script: false };
        s.history.insert("f".into(), History { spans: [("PyPI|evil".to_string(), vec![span("1.0"), span("2.0")])].into(), ..Default::default() });
        s.past_matches.insert("PyPI|evil|1.0".into(), vec!["MAL-1".into()]);
        s.past_vulns.insert("MAL-1".into(), Vuln { id: "MAL-1".into(), aliases: vec!["GHSA-m".into()], malware: true, ..Default::default() });
        let found = risks(&s);
        let short: Vec<_> = found.iter().map(|x| (x.title.as_str(), x.url.as_str())).collect();
        assert_eq!(short, [("evil 1.0 was in requirements.txt earlier", "https://osv.dev/vulnerability/MAL-1")]);
        assert!(found[0].detail.starts_with("OSV reports"));

        // GitHub's report of the same thing is shown once.
        let package = AdvisoryPackage { ecosystem: "PyPI".into(), name: "evil".into(), range: "= 1.0".into(), fixed: None };
        s.advisories.push(Advisory { id: "GHSA-m".into(), kind: "malware".into(), packages: vec![package], ..Default::default() });
        let found = risks(&s);
        assert_eq!((found.len(), found[0].detail.starts_with("GitHub reports")), (1, true));
    }

    #[test]
    fn weighs_extensions_by_their_marketplace_listing() {
        let ext = |id: &str, editor: &str, age: i64| Extension { id: id.into(), version: "1.0.0".into(), editor: editor.into(), path: id.into(), installed: now() - age };
        let machine = Machine {
            scanned: 1,
            extensions: vec![ext("gone.away", "VS Code", 90 * 86_400), ext("Nobody.Tool", "Cursor", 3600), ext("small.old", "VS Code", 90 * 86_400), ext("big.old", "VS Code", 90 * 86_400)],
            ..Default::default()
        };
        let mut s = State { machine, ..Default::default() };
        let listing = |found, verified, installs| Listing { checked: 1, found, verified, installs };
        s.listings.insert("vscode|gone.away".into(), listing(false, false, 0));
        s.listings.insert("openvsx|nobody.tool".into(), listing(true, false, 12));
        s.listings.insert("vscode|small.old".into(), listing(true, false, 40));
        s.listings.insert("vscode|big.old".into(), listing(true, false, 2_000_000));
        let found = risks(&s);
        let short: Vec<_> = found.iter().map(|x| (x.title.as_str(), x.severity)).collect();
        assert_eq!(short, [
            ("Nobody.Tool 1.0.0 is new in Cursor", "moderate"),
            ("gone.away is not in the VS Code Marketplace", "moderate"),
            ("small.old comes from a little-known publisher", "low"),
        ]);
        assert!(found[0].detail.ends_with("the Open VSX counts 12 installs."));
    }

    #[test]
    fn finds_secrets_without_keeping_them() {
        let token = fake("ghp_", 36);
        let s = found(&format!("a\nconst t = \"{token}\";"), "src/a.ts");
        assert_eq!((s.len(), s[0].line, s[0].rule.as_str(), s[0].test), (1, 2, "GitHub token", false));
        let stored = serde_json::to_string(&s).unwrap();
        assert!(!stored.contains(&token) && !stored.contains(&token[8..20]));
        assert!(found(&token, "src/a.test.ts")[0].test);
        let key = format!("-----BEGIN {} KEY-----\nMIIEvQIBADANBgkqhkiG9w0B\n", "PRIVATE");
        assert_eq!(found(&key, "k.pem")[0].rule, "Private key");
    }

    #[test]
    fn every_pattern_passes_the_quick_check() {
        let key = fake("", 80);
        let samples = [
            "AKIAQ7ZKWXBTRVLCYDHF".to_string(), fake("ghs_", 36), fake("github_pat_", 70), fake("glpat-", 20), fake("rk_live_", 24), fake("npm_", 36),
            fake("pypi-AgEI", 60), fake("sk-ant-api03-", 70), format!("sk-proj-{}T3BlbkFJ{}", &key[..20], &key[20..40]), fake("xoxb-", 24),
            format!("SG.{}.{}", &key[..22], &key[22..65]), format!("dop_v1_{}", "0a1b2c3d4e5f6789".repeat(4)), fake("hf_", 34),
            format!("https://hooks.slack.com/services/T0A1B2C3D/B0A1B2C3D/{}", &key[..24]),
            format!("https://discord.com/api/webhooks/112233445566778899/{}", &key[..60]), format!("12345678:AA{}", &key[..33]),
            format!("-----BEGIN RSA {} KEY-----\nMIIEvQIBADANBgkqhkiG9w0B", "PRIVATE"), "mongodb+srv://app:k2j3h4k2@db.acme.com".into(), fake("AIza", 35),
        ];
        let rules: HashSet<String> = samples.iter().flat_map(|s| found(s, "a.ts")).map(|s| s.rule).collect();
        assert_eq!(rules.len(), SECRETS.len(), "{rules:?}");
    }

    #[test]
    fn ignores_placeholders() {
        for t in [
            "AKIAIOSFODNN7EXAMPLE",
            concat!("sk_", "live_xxxxxxxxxxxxxxxxxxxxxxxx"),
            "postgres://user:password@db.acme.com/x",
            "postgres://app:s3cretish9@localhost:5432/x",
            "postgres://app:${DB_PASS}@db.acme.com/x",
            "mysql://app:k2j3h4k2@db:3306/x",
        ] {
            assert!(found(t, "a.ts").is_empty(), "{t}");
        }
        assert_eq!(found("postgres://app:k2j3h4k2@db.acme.com/x", "a.ts")[0].hint, "postgres://…@db.acme.com");
    }

    #[test]
    fn reads_workflows() {
        let mut t = Threats::default();
        let sha = "34e114876b0b11c390a56381ad16ebd13914f8d5";
        let y = format!(
            "steps:\n  - uses: actions/checkout@v4\n  - uses: acme/deploy/sub@main # x\n  - uses: 'tj-actions/changed-files@{sha}' # v44.5.1\n  - uses: ./local\n  - uses: docker://alpine:3\n    with:\n      node-version: 16\n      python-version: ${{{{ matrix.p }}}}\n"
        );
        workflow(&y, ".github/workflows/ci.yml", &mut t);
        let got: Vec<_> = t.actions.iter().map(|a| (a.name.as_str(), a.version.as_deref(), a.line)).collect();
        assert_eq!(got, [("actions/checkout", Some("v4"), 2), ("acme/deploy", None, 3), ("tj-actions/changed-files", Some("44.5.1"), 4)]);
        assert_eq!((t.runtimes.len(), t.runtimes[0].version.as_str()), (1, "16"));
    }

    #[test]
    fn compares_moving_action_tags() {
        let v = intel::parse_vuln(&serde_json::json!({"id": "GHSA-x", "affected": [
            {"package": {"ecosystem": "GitHub Actions", "name": "a/b"}, "ranges": [{"type": "ECOSYSTEM", "events": [{"introduced": "4.0.0"}, {"fixed": "4.1.3"}]}]},
            {"package": {"ecosystem": "GitHub Actions", "name": "c/d"}, "ranges": [{"type": "ECOSYSTEM", "events": [{"introduced": "0"}, {"last_affected": "45.0.7"}]}]}
        ]}));
        let hit = |n: &str, ver: &str| v.affects("GitHub Actions", n, ver);
        assert!(hit("a/b", "v4.1.2") && hit("a/b", "v4.0"));
        assert!(!hit("a/b", "v4") && !hit("a/b", "v3") && !hit("a/b", "v4.1.3"));
        assert!(hit("c/d", "v45.0.7") && hit("c/d", "v44") && !hit("c/d", "v46"));
        assert_eq!(v.fix_for("GitHub Actions", "a/b", "v4.1.2").as_deref(), Some("4.1.3"));
    }

    #[test]
    fn reads_images() {
        let mut v = vec![];
        dockerfile("ARG V=18\nFROM --platform=linux/amd64 node:${V}-alpine3.16 AS build\nFROM build AS t\nFROM scratch\nFROM $X\nfrom debian:buster-slim", "Dockerfile", &mut v);
        compose("services:\n  db:\n    image: \"postgres:${PG:-12}\" # x\n  a:\n    image: -evil", "compose.yaml", &mut v);
        let names: Vec<_> = v.iter().map(|i| (i.image.as_str(), i.line)).collect();
        assert_eq!(names, [("node:18-alpine3.16", 2), ("debian:buster-slim", 6), ("postgres:12", 3)]);
        let r: Vec<_> = v.iter().flat_map(image_runtimes).map(|r| format!("{} {}", r.product, r.version)).collect();
        assert_eq!(r, ["nodejs 18", "alpine-linux 3.16", "debian buster", "postgresql 12"]);
        assert!(is_floating("nginx") && is_floating("localhost:5000/app:latest") && !is_floating("nginx:1.27"));
    }

    #[test]
    fn knows_when_support_ends() {
        let c = parse_cycles(&serde_json::json!([
            {"cycle": "22", "eol": "2999-01-01", "latest": "22.1"}, {"cycle": "2", "eol": true},
            {"cycle": "10", "codename": "Buster", "eol": "2022-09-10"}, {"cycle": "1", "eol": false}]));
        assert_eq!(cycle_of(&c, "22.4.0").unwrap().cycle, "22");
        assert_eq!(cycle_of(&c, "buster").unwrap().cycle, "10");
        assert!(cycle_of(&c, "3").is_none());
        assert_eq!(support(cycle_of(&c, "10").unwrap()), Some((true, "on 10 September 2022".into())));
        assert!(support(&c[0]).is_none() && support(&c[3]).is_none() && support(&c[1]).unwrap().0);
    }

    #[test]
    fn reads_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        let r = dir.path();
        let put = |p: &str, t: &str| {
            std::fs::create_dir_all(r.join(p).parent().unwrap()).unwrap();
            std::fs::write(r.join(p), t).unwrap();
        };
        let token = fake("npm_", 36);
        put(".git/config", "[remote \"origin\"]\n\turl = git@github.com:Acme/shop.git\n");
        put(".gitignore", ".env.local\n");
        put(".env", &format!("T={token}"));
        put(".env.local", &format!("T={}", fake("npm_", 35) + "z"));
        put("node_modules/x/index.js", &token);
        put(".github/workflows/ci.yml", "- uses: acme/own@main\n- uses: other/thing@main\n");
        put("node_modules/.pnpm/@s+a@1.0.0_peer/node_modules/@s/a/package.json", r#"{"version":"1.0.0","scripts":{"postinstall":"node x.js"}}"#);
        let pkg = Installed { ecosystem: "npm".into(), name: "@s/a".into(), version: "1.0.0".into(), direct: true, dev: false, lockfile: "pnpm-lock.yaml".into(), via: vec![] };
        let t = find(r, &[pkg]);
        assert_eq!(t.owner, "acme");
        assert_eq!(t.secrets.iter().map(|s| s.path.as_str()).collect::<Vec<_>>(), [".env"]);
        assert_eq!(t.scripts[0].command, "node x.js");
        let package = Installed { ecosystem: "npm".into(), name: "@s/a".into(), version: "1.0.0".into(), direct: true, dev: false, lockfile: "pnpm-lock.yaml".into(), via: vec![] };
        let old = Installed { name: "old".into(), ..package.clone() };
        let releases = HashMap::from([("npm|@s/a|1.0.0".to_string(), now() - 2 * 86_400), ("npm|old|1.0.0".to_string(), now() - 9 * 86_400)]);
        let state = State { releases, folders: vec![Folder { id: "f".into(), scan: Scan { threats: t, packages: vec![package, old], ..Default::default() }, ..Default::default() }], ..Default::default() };
        let kinds: Vec<_> = risks(&state).iter().map(|r| (r.kind, r.severity)).collect();
        assert_eq!(kinds, [("secret", "critical"), ("release", "high"), ("action", "moderate"), ("script", "note")]);
    }
}
