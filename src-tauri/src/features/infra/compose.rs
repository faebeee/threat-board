//! Unsafe settings in Compose files: full control of the host, database ports open to the network, passwords.
use super::yaml::{key, line_from, list, scalar};
use super::{DATA_PORTS, Found, is_literal_secret, names_secret};
use serde_yaml_ng::Value;

/// The host side of a published port and the container's port, when it is not bound to this computer only.
fn published(v: &Value) -> Option<u16> {
    if let Some(target) = key(v, "target") {
        let local = key(v, "host_ip").map(scalar).is_some_and(|ip| ip.starts_with("127.") || ip == "::1");
        return if local { None } else { scalar(target).parse().ok() };
    }
    let text = scalar(v);
    let text = text.split('/').next().unwrap_or_default();
    if text.starts_with("127.") || text.starts_with("localhost:") || text.starts_with("[::1]") {
        return None;
    }
    // "5432:5432", "0.0.0.0:5432:5432" and "5432", which is published on a random port.
    text.rsplit(':').next()?.parse().ok()
}

/// `NAME: value` or `- NAME=value`.
fn environment(service: &Value) -> Vec<(String, String)> {
    match key(service, "environment") {
        Some(Value::Mapping(m)) => m.iter().map(|(k, v)| (scalar(k), scalar(v))).collect(),
        Some(Value::Sequence(l)) => l.iter().filter_map(|v| v.as_str()?.split_once('=').map(|(k, v)| (k.into(), v.into()))).collect(),
        _ => vec![],
    }
}

/// Looks through one Compose file. One that is not valid YAML gives nothing.
pub fn find(text: &str, out: &mut Found) {
    let Ok(mut doc) = serde_yaml_ng::from_str::<Value>(text) else { return };
    let _ = doc.apply_merge();
    let services = key(&doc, "services").and_then(Value::as_mapping);
    let top = line_from(text, "services:", 1);
    for (name, s) in services.into_iter().flatten() {
        let name = scalar(name);
        let start = line_from(text, &format!("{name}:"), top + 1);
        if key(s, "privileged").and_then(Value::as_bool) == Some(true) {
            out.issue("compose-privileged", name.clone(), line_from(text, "privileged:", start));
        }
        let mounts = list(s, "volumes").map(|v| key(v, "source").map(scalar).unwrap_or_else(|| scalar(v)));
        if mounts.into_iter().any(|m| m.contains("docker.sock")) {
            out.issue("docker-socket", name.clone(), line_from(text, "docker.sock", start));
        }
        for setting in ["network_mode", "pid", "ipc"] {
            if key(s, setting).map(scalar).as_deref() == Some("host") {
                out.issue("host-namespace", format!("{name} ({setting})"), line_from(text, &format!("{setting}:"), start));
            }
        }
        for cap in list(s, "cap_add").map(scalar).filter(|c| matches!(c.trim_start_matches("CAP_"), "ALL" | "SYS_ADMIN" | "SYS_PTRACE" | "SYS_MODULE")) {
            out.issue("capabilities", format!("{name} ({cap})"), line_from(text, &cap, start));
        }
        for port in list(s, "ports").filter_map(published).filter(|p| DATA_PORTS.contains(p)) {
            out.issue("compose-db-port", format!("{name} ({port})"), line_from(text, &port.to_string(), start));
        }
        for (var, _) in environment(s).into_iter().filter(|(k, v)| names_secret(k) && is_literal_secret(v)) {
            let line = line_from(text, &var, start);
            out.issue("env-secret", format!("{var} of {name}"), line);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::run;
    use super::*;

    #[test]
    fn finds_what_opens_the_host_or_a_database() {
        let (got, _) = run(
            find,
            "services:\n  db:\n    image: postgres:16\n    ports:\n      - \"5432:5432\"\n    environment:\n      POSTGRES_PASSWORD: k3Jd93kfLsQ\n      OTHER_TOKEN: ${T}\n  agent:\n    privileged: true\n    pid: host\n    cap_add: [SYS_ADMIN]\n    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock\n",
        );
        assert_eq!(
            got,
            [
                ("compose-db-port", "db (5432)".to_string(), 5),
                ("env-secret", "POSTGRES_PASSWORD of db".into(), 7),
                ("compose-privileged", "agent".into(), 10),
                ("docker-socket", "agent".into(), 14),
                ("host-namespace", "agent (pid)".into(), 11),
                ("capabilities", "agent (SYS_ADMIN)".into(), 12),
            ]
        );
    }

    #[test]
    fn leaves_local_ports_and_development_passwords_alone() {
        let text = "services:\n  db:\n    ports: [\"127.0.0.1:5432:5432\", \"8080:80\"]\n    environment: [\"POSTGRES_PASSWORD=postgres\"]\n  c:\n    ports:\n      - target: 6379\n        host_ip: 127.0.0.1\n";
        assert!(run(find, text).0.is_empty());
        assert!(run(find, "services: [").0.is_empty());
        assert_eq!(run(find, "services:\n  c:\n    ports:\n      - target: 6379\n        published: 6379\n").0.len(), 1);
    }
}
