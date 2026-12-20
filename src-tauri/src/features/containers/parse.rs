//! Finds the container images a project uses, in Dockerfiles, compose files and workflows.
use crate::shared::model::*;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

/// Whether a file name is a Dockerfile or Containerfile.
pub fn is_dockerfile(name: &str) -> bool {
    let n = name.to_lowercase();
    matches!(&*n, "dockerfile" | "containerfile") || n.starts_with("dockerfile.") || n.ends_with(".dockerfile")
}

/// Whether a file name is a compose file.
pub fn is_compose(name: &str) -> bool {
    (name.starts_with("docker-compose") || name.starts_with("compose.") || name == "compose") && (name.ends_with(".yml") || name.ends_with(".yaml"))
}

/// A YAML scalar without its comment and quotes.
pub fn clean_yaml(s: &str) -> String {
    s.split(" #").next().unwrap_or_default().trim().trim_matches(['"', '\'']).to_string()
}

/// Whether the text is an image reference worth checking. Also keeps anything odd away from the command line
/// of the image scanner.
pub fn is_image(s: &str) -> bool {
    static RE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^[a-z0-9][a-z0-9._/-]*(?::\d+/[a-z0-9._/-]+)?(?::[\w][\w.-]*)?(?:@sha256:[a-f0-9]{64})?$").unwrap());
    // `localhost/` images are built on this machine and exist nowhere else.
    s != "scratch" && !s.starts_with("localhost/") && RE.is_match(s)
}

/// Base images of a Dockerfile, with build arguments filled in and its own build stages left out.
pub fn dockerfile(text: &str, rel: &str, out: &mut Vec<ImageUse>) {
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
                if let [_, as_, name, ..] = rest[..]
                    && as_.eq_ignore_ascii_case("as")
                {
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

/// Images of a compose file, with `${VAR:-default}` replaced by the default.
pub fn compose(text: &str, rel: &str, out: &mut Vec<ImageUse>) {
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
pub fn is_floating(image: &str) -> bool {
    !image.contains("@sha256:") && matches!(split_image(image).1, "" | "latest")
}

/// The runtime and operating system versions an image's name and tag reveal, such as Node.js 18 and Alpine 3.16.
pub fn runtimes(i: &ImageUse) -> Vec<Runtime> {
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
    let mut add = |product: &str, version: &str| out.push(Runtime { product: product.into(), version: version.into(), path: i.path.clone(), line: i.line });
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_images() {
        let mut v = vec![];
        dockerfile(
            "ARG V=18\nFROM --platform=linux/amd64 node:${V}-alpine3.16 AS build\nFROM build AS t\nFROM scratch\nFROM $X\nfrom debian:buster-slim",
            "Dockerfile",
            &mut v,
        );
        compose("services:\n  db:\n    image: \"postgres:${PG:-12}\" # x\n  a:\n    image: -evil", "compose.yaml", &mut v);
        let names: Vec<_> = v.iter().map(|i| (i.image.as_str(), i.line)).collect();
        assert_eq!(names, [("node:18-alpine3.16", 2), ("debian:buster-slim", 6), ("postgres:12", 3)]);
        let r: Vec<_> = v.iter().flat_map(runtimes).map(|r| format!("{} {}", r.product, r.version)).collect();
        assert_eq!(r, ["nodejs 18", "alpine-linux 3.16", "debian buster", "postgresql 12"]);
        assert!(is_floating("nginx") && is_floating("localhost:5000/app:latest") && !is_floating("nginx:1.27"));
    }

    #[test]
    fn knows_container_files() {
        assert!(is_dockerfile("Dockerfile") && is_dockerfile("api.Dockerfile") && is_dockerfile("Containerfile") && !is_dockerfile("docker.md"));
        assert!(is_compose("compose.yaml") && is_compose("docker-compose.prod.yml") && !is_compose("compose.json"));
        assert_eq!(clean_yaml(" \"node:20\" # pinned"), "node:20");
        assert!(is_image("ghcr.io/acme/app:1.2") && !is_image("scratch") && !is_image("localhost/x") && !is_image("-evil"));
    }
}
