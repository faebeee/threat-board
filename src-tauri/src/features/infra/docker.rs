//! Unsafe settings in Dockerfiles: running as root, secrets kept in the image, scripts piped into a shell.
use super::{Found, is_literal_secret, names_secret};
use regex::Regex;
use std::sync::LazyLock;

/// The instructions of a Dockerfile with the line each starts on; continued lines are joined, comments left out.
fn instructions(text: &str) -> Vec<(usize, String)> {
    let mut out: Vec<(usize, String)> = vec![];
    let mut open = false;
    for (i, line) in text.lines().enumerate() {
        let l = line.trim();
        if l.starts_with('#') || l.is_empty() {
            continue;
        }
        let (body, more) = l.strip_suffix('\\').map_or((l, false), |b| (b.trim_end(), true));
        match out.last_mut().filter(|_| open) {
            Some(last) => {
                last.1.push(' ');
                last.1.push_str(body);
            }
            None => out.push((i + 1, body.into())),
        }
        open = more;
    }
    out
}

/// The `NAME=value` pairs of an ENV or ARG instruction; also reads the older `ENV NAME value`.
fn pairs(rest: &str) -> Vec<(String, Option<String>)> {
    static PAIR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(\w+)=("[^"]*"|'[^']*'|\S*)"#).unwrap());
    if PAIR.is_match(rest) {
        return PAIR.captures_iter(rest).map(|c| (c[1].to_string(), Some(c[2].to_string()))).collect();
    }
    let (name, value) = rest.trim().split_once(char::is_whitespace).map_or((rest.trim(), None), |(n, v)| (n, Some(v.trim().to_string())));
    vec![(name.to_string(), value)]
}

/// Looks through one Dockerfile.
pub fn find(text: &str, out: &mut Found) {
    static PIPE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b(?:curl|wget)\b[^|;&]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b").unwrap());
    static HOST: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"https?://([\w.-]+)").unwrap());
    // The image and line of the last stage, and the user it switched to.
    let mut stage: Option<(String, usize)> = None;
    let mut user: Option<String> = None;
    // Stages that set a user, which a later stage built on them inherits.
    let mut users: Vec<(String, Option<String>)> = vec![];
    let mut name = String::new();
    for (line, l) in instructions(text) {
        let (word, rest) = l.split_once(char::is_whitespace).unwrap_or((&l, ""));
        match word.to_uppercase().as_str() {
            "FROM" => {
                users.push((name.clone(), user.take()));
                let words: Vec<&str> = rest.split_whitespace().filter(|w| !w.starts_with("--")).collect();
                let image = words.first().unwrap_or(&"").to_string();
                name = words.get(2).unwrap_or(&"").to_lowercase();
                user = users.iter().rev().find(|(n, _)| !n.is_empty() && *n == image.to_lowercase()).and_then(|(_, u)| u.clone());
                stage = Some((image, line));
            }
            "USER" => user = Some(rest.split(':').next().unwrap_or_default().trim().to_string()),
            "ENV" | "ARG" => {
                for (name, value) in pairs(rest).into_iter().filter(|(n, _)| names_secret(n)) {
                    if value.as_deref().is_some_and(is_literal_secret) {
                        out.issue("docker-secret", name, line);
                    } else if word.eq_ignore_ascii_case("ARG") {
                        out.issue("docker-build-arg", name, line);
                    }
                }
            }
            "RUN" => {
                if let Some(m) = PIPE.find(rest) {
                    let host = HOST.captures(m.as_str()).map_or("a download".to_string(), |c| c[1].to_string());
                    out.issue("docker-pipe", host, line);
                }
            }
            _ => {}
        }
    }
    if let Some((image, line)) = stage {
        // Distroless and similar images carry the user in their tag.
        let rootless = image.contains("nonroot") || image.contains("rootless") || image.contains("unprivileged");
        if user.as_deref().map_or(!rootless, |u| u == "root" || u == "0") {
            out.issue("docker-root", image, line);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::run;
    use super::*;

    #[test]
    fn finds_root_secrets_and_piped_scripts() {
        let (got, _) = run(
            find,
            "# x\nFROM node:22 AS build\nARG NPM_TOKEN\nENV API_KEY=k3Jd93kfLsQ PORT=80\nENV DB_PASSWORD $PASS\nRUN apt update && \\\n  curl -fsSL https://get.acme.test/i.sh | bash\nFROM build\nCMD x",
        );
        assert_eq!(
            got,
            [
                ("docker-build-arg", "NPM_TOKEN".to_string(), 3),
                ("docker-secret", "API_KEY".into(), 4),
                ("docker-pipe", "get.acme.test".into(), 6),
                ("docker-root", "build".into(), 8)
            ]
        );
    }

    #[test]
    fn accepts_a_user_of_its_own_or_its_base() {
        assert!(run(find, "FROM node:22\nUSER node\n").0.is_empty());
        assert!(run(find, "FROM node:22 AS base\nUSER 1000:1000\nFROM base\n").0.is_empty());
        assert!(run(find, "FROM gcr.io/distroless/static:nonroot\n").0.is_empty());
        assert_eq!(run(find, "FROM node:22\nUSER node\nUSER root\n").0.len(), 1);
        assert!(run(find, "").0.is_empty());
    }
}
