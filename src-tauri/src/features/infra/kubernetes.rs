//! Unsafe settings in Kubernetes manifests: control of the node, roles that may do everything, secrets in the
//! repository, databases reachable from outside. Helm templates are not valid YAML before they are rendered, so
//! they are not read.
use super::yaml::{at, key, line_from, list, scalar};
use super::{Found, is_literal_secret, is_sensitive, names_secret};
use serde::Deserialize;
use serde_yaml_ng::Value;

/// The pod a workload starts, if the manifest is one.
fn pod<'a>(kind: &str, doc: &'a Value) -> Option<&'a Value> {
    match kind {
        "Pod" => key(doc, "spec"),
        "Deployment" | "StatefulSet" | "DaemonSet" | "ReplicaSet" | "Job" => at(doc, &["spec", "template", "spec"]),
        "CronJob" => at(doc, &["spec", "jobTemplate", "spec", "template", "spec"]),
        _ => None,
    }
}

/// Whether a security context makes sure the process is not root.
fn not_root(v: &Value) -> bool {
    let ctx = |k: &str| at(v, &["securityContext", k]);
    ctx("runAsNonRoot").and_then(Value::as_bool) == Some(true) || ctx("runAsUser").and_then(Value::as_u64).is_some_and(|u| u > 0)
}

fn check_pod(name: &str, pod: &Value, text: &str, start: usize, out: &mut Found) {
    for setting in ["hostNetwork", "hostPID", "hostIPC"] {
        if key(pod, setting).and_then(Value::as_bool) == Some(true) {
            out.issue("host-namespace", format!("{name} ({setting})"), line_from(text, setting, start));
        }
    }
    for path in list(pod, "volumes").filter_map(|v| at(v, &["hostPath", "path"])).map(scalar) {
        let risky = path == "/"
            || ["/etc", "/var/run", "/run", "/var/lib/kubelet", "/var/lib/docker", "/root", "/home", "/proc", "/sys", "/dev"]
                .iter()
                .any(|p| path.starts_with(p));
        if risky {
            out.issue("k8s-host-path", format!("{name} ({path})"), line_from(text, "hostPath", start));
        }
    }
    let containers: Vec<&Value> = list(pod, "containers").chain(list(pod, "initContainers")).collect();
    for c in &containers {
        let label = format!("{name}/{}", key(c, "name").map(scalar).unwrap_or_default());
        if at(c, &["securityContext", "privileged"]).and_then(Value::as_bool) == Some(true) {
            out.issue("k8s-privileged", label.clone(), line_from(text, "privileged:", start));
        }
        if let Some(caps) = at(c, &["securityContext", "capabilities"]) {
            for cap in list(caps, "add").map(scalar).filter(|c| matches!(c.as_str(), "ALL" | "SYS_ADMIN" | "SYS_PTRACE" | "SYS_MODULE")) {
                out.issue("capabilities", format!("{label} ({cap})"), line_from(text, &cap, start));
            }
        }
        for e in list(c, "env") {
            let var = key(e, "name").map(scalar).unwrap_or_default();
            if names_secret(&var) && key(e, "value").map(scalar).is_some_and(|v| is_literal_secret(&v)) {
                let line = line_from(text, &var, start);
                out.issue("env-secret", format!("{var} of {label}"), line);
            }
        }
    }
    if !containers.is_empty() && !not_root(pod) && !containers.iter().all(|c| not_root(c)) {
        out.issue("k8s-root", name, start);
    }
}

/// Looks through one YAML file, which may hold several manifests. Other YAML gives nothing.
pub fn find(text: &str, out: &mut Found) {
    if !text.contains("apiVersion:") || !text.contains("kind:") {
        return;
    }
    let mut from = 1;
    for part in serde_yaml_ng::Deserializer::from_str(text) {
        let Ok(doc) = Value::deserialize(part) else { return };
        let (Some(kind), Some(name)) = (key(&doc, "kind").map(scalar), at(&doc, &["metadata", "name"]).map(scalar)) else { continue };
        let start = line_from(text, &format!("kind: {kind}"), from);
        from = start + 1;
        let label = format!("{kind} {name}");
        if let Some(pod) = pod(&kind, &doc) {
            check_pod(&label, pod, text, start, out);
        }
        match kind.as_str() {
            "Secret" => {
                let plain = key(&doc, "stringData").and_then(Value::as_mapping).into_iter().flatten().any(|(_, v)| is_literal_secret(&scalar(v)));
                let encoded = key(&doc, "data")
                    .and_then(Value::as_mapping)
                    .into_iter()
                    .flatten()
                    .any(|(_, v)| scalar(v).len() >= 8 && !scalar(v).starts_with(['$', '<']));
                // SOPS encrypts the values in place and says so.
                if (plain || encoded) && key(&doc, "sops").is_none() {
                    out.issue("k8s-secret", name, start);
                }
            }
            "Role" | "ClusterRole" => {
                let any = |rule: &Value, k: &str| list(rule, k).any(|v| scalar(v) == "*");
                if list(&doc, "rules").any(|r| any(r, "verbs") && any(r, "resources")) {
                    out.issue("k8s-rbac", label, start);
                }
            }
            "ClusterRoleBinding" if at(&doc, &["roleRef", "name"]).map(scalar).as_deref() == Some("cluster-admin") => out.issue("k8s-rbac", label, start),
            "Service" => {
                let kind = at(&doc, &["spec", "type"]).map(scalar).unwrap_or_default();
                if matches!(kind.as_str(), "LoadBalancer" | "NodePort") {
                    let ports = key(&doc, "spec").map(|s| list(s, "ports").filter_map(|p| scalar(key(p, "port")?).parse::<u16>().ok()).collect::<Vec<_>>());
                    match ports.into_iter().flatten().find(|p| is_sensitive(*p)) {
                        Some(p) => out.issue("k8s-public-db", format!("{name} ({p})"), start),
                        None if kind == "LoadBalancer" => out.entry("load-balancer", name, start),
                        None => {}
                    }
                }
            }
            "Ingress" => {
                if at(&doc, &["spec", "tls"]).is_none() {
                    out.issue("k8s-ingress-tls", name.clone(), start);
                }
                out.entry("ingress", name, start);
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::run;
    use super::*;

    #[test]
    fn finds_control_of_the_node_and_open_databases() {
        let text = "apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: api\nspec:\n  template:\n    spec:\n      hostNetwork: true\n      volumes:\n        - name: s\n          hostPath:\n            path: /var/run/docker.sock\n      containers:\n        - name: app\n          env:\n            - name: DB_PASSWORD\n              value: k3Jd93kfLsQ\n          securityContext:\n            privileged: true\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: db\nspec:\n  type: LoadBalancer\n  ports:\n    - port: 5432\n---\napiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: web\nspec: {}\n";
        let (got, entries) = run(find, text);
        assert_eq!(
            got,
            [
                ("host-namespace", "Deployment api (hostNetwork)".to_string(), 8),
                ("k8s-host-path", "Deployment api (/var/run/docker.sock)".into(), 11),
                ("k8s-privileged", "Deployment api/app".into(), 19),
                ("env-secret", "DB_PASSWORD of Deployment api/app".into(), 16),
                ("k8s-root", "Deployment api".into(), 2),
                ("k8s-public-db", "db (5432)".into(), 22),
                ("k8s-ingress-tls", "web".into(), 31),
            ]
        );
        assert_eq!(entries, [("ingress", "web".to_string())]);
    }

    #[test]
    fn finds_secrets_and_roles() {
        let text = "apiVersion: v1\nkind: Secret\nmetadata: {name: s}\ndata: {p: azNKZDkza2ZMc1E=}\n---\napiVersion: v1\nkind: Secret\nmetadata: {name: enc}\ndata: {p: azNKZDkza2ZMc1E=}\nsops: {}\n---\napiVersion: v1\nkind: ClusterRole\nmetadata: {name: all}\nrules: [{verbs: ['*'], resources: ['*']}]\n---\napiVersion: v1\nkind: ClusterRoleBinding\nmetadata: {name: bot}\nroleRef: {name: cluster-admin}\n";
        let (got, _) = run(find, text);
        assert_eq!(
            got.iter().map(|g| (g.0, g.1.as_str())).collect::<Vec<_>>(),
            [("k8s-secret", "s"), ("k8s-rbac", "ClusterRole all"), ("k8s-rbac", "ClusterRoleBinding bot")]
        );
    }

    #[test]
    fn accepts_a_hardened_pod_and_ignores_other_yaml() {
        let pod = "apiVersion: v1\nkind: Pod\nmetadata: {name: p}\nspec:\n  securityContext: {runAsNonRoot: true}\n  containers: [{name: a}]\n";
        assert!(run(find, pod).0.is_empty());
        assert!(run(find, "a: 1\n").0.is_empty());
        assert!(run(find, "apiVersion: v1\nkind: {{ .Values.kind }}\n").0.is_empty());
    }
}
