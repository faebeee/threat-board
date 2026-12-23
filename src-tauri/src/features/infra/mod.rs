//! Unsafe settings in infrastructure files (README "Infrastructure"): Dockerfiles, Compose files, Kubernetes
//! manifests and Terraform. The files are only read, on this computer; nothing is asked of a cloud or a cluster.
mod compose;
mod docker;
mod kubernetes;
mod terraform;
mod yaml;

use crate::shared::findings::{AddRisk, Place};
use crate::shared::model::*;
use crate::shared::paths::is_test;
use regex::Regex;
use std::collections::BTreeMap;
use std::sync::LazyLock;

/// Ports that databases, caches and queues listen on, which nobody outside should reach.
const DATA_PORTS: &[u16] = &[1433, 1521, 2379, 3306, 5432, 5672, 5984, 6379, 7000, 8086, 9042, 9200, 9300, 11211, 15672, 27017, 27018];
/// Ports for administration.
const ADMIN_PORTS: &[u16] = &[22, 23, 135, 445, 2375, 2376, 3389, 5900, 5985, 6443, 10250];

/// Whether a port belongs to a database or to administration.
fn is_sensitive(port: u16) -> bool {
    DATA_PORTS.contains(&port) || ADMIN_PORTS.contains(&port)
}

/// What a file adds: findings, and what it puts on the internet on purpose.
#[derive(Default)]
struct Found {
    issues: Vec<(&'static str, String, usize)>,
    entries: Vec<(&'static str, String, usize)>,
}

impl Found {
    fn issue(&mut self, rule: &'static str, what: impl Into<String>, line: usize) {
        self.issues.push((rule, what.into(), line));
    }

    fn entry(&mut self, rule: &'static str, what: impl Into<String>, line: usize) {
        self.entries.push((rule, what.into(), line));
    }
}

/// Whether a variable of this name holds a secret.
fn names_secret(name: &str) -> bool {
    static RE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)(?:^|_|-)(?:password|passwd|secret|token|api_?key|private_?key|access_?key|credentials?)(?:$|_key$|_value$)").unwrap()
    });
    // Names of where a secret is, rather than the secret.
    let l = name.to_lowercase();
    RE.is_match(name) && !["_file", "_path", "_name", "_arn", "_id", "_url"].iter().any(|e| l.ends_with(e))
}

/// Whether a value is written out, rather than a reference to one, empty or an obvious stand-in.
fn is_literal_secret(value: &str) -> bool {
    let v = value.trim().trim_matches(['"', '\'']);
    let l = v.to_lowercase();
    v.len() >= 6
        && !["$", "{{", "<", "%"].iter().any(|m| v.starts_with(m))
        && !v.contains("${")
        && ![
            "password",
            "passwd",
            "secret",
            "changeme",
            "change_me",
            "change-me",
            "example",
            "postgres",
            "placeholder",
            "your",
            "xxx",
            "dummy",
            "todo",
            "true",
            "false",
        ]
        .iter()
        .any(|w| l.contains(w))
}

/// Whether a change to a file of this name should rescan its folder. Kubernetes manifests have no name of their own.
pub fn is_watched(name: &str) -> bool {
    name.ends_with(".tf")
}

/// Reads one file, when it is an infrastructure file, for unsafe settings.
pub fn read(name: &str, text: &str, rel: &str, dockerfile: bool, is_compose: bool, out: &mut Threats) {
    let mut found = Found::default();
    if dockerfile {
        docker::find(text, &mut found);
    } else if is_compose {
        compose::find(text, &mut found);
    } else if name.ends_with(".tf") {
        terraform::find(text, &mut found);
    } else if name.ends_with(".tfstate") || name.ends_with(".tfstate.backup") {
        found.issue("tf-state", name, 0);
    } else if name.ends_with(".yml") || name.ends_with(".yaml") {
        kubernetes::find(text, &mut found);
    }
    let place = |(rule, what, line): (&str, String, usize)| InfraIssue { rule: rule.into(), what, path: rel.into(), line };
    out.infra.extend(found.issues.into_iter().map(place));
    out.entries.extend(found.entries.into_iter().map(place));
}

struct Rule {
    severity: &'static str,
    title: &'static str,
    detail: &'static str,
    advice: &'static str,
    url: &'static str,
}

const DOCKER_DOCS: &str = "https://cheatsheetseries.owasp.org/cheatsheets/Docker_Security_Cheat_Sheet.html";
const K8S_DOCS: &str = "https://kubernetes.io/docs/concepts/security/pod-security-standards/";
const TF_SECRETS: &str = "https://developer.hashicorp.com/terraform/language/manage-sensitive-data";

/// What a rule says. `{}` in the title stands for what was found.
fn rule(id: &str) -> Option<Rule> {
    let r = |severity, title, detail, advice, url| Some(Rule { severity, title, detail, advice, url });
    match id {
        "docker-root" => r(
            "low",
            "The container runs as root ({})",
            "No USER is set in the last stage, so the app runs as root. Someone who breaks into the app then has root inside the container, which makes breaking out of it easier.",
            "Create a user in the Dockerfile and switch to it with USER before the final command. Many images bring one, such as USER node.",
            DOCKER_DOCS,
        ),
        "docker-secret" => r(
            "high",
            "A secret is written into the image: {}",
            "The value of an ENV or ARG stays in the image. Everyone who can pull the image can read it with docker history or docker inspect.",
            "Replace the secret at its provider, then pass it when the container starts, or during the build with RUN --mount=type=secret.",
            "https://docs.docker.com/build/building/secrets/",
        ),
        "docker-build-arg" => r(
            "moderate",
            "A secret is passed as a build argument: {}",
            "The value of a build argument can be kept in the image's history, where everyone who can pull the image can read it.",
            "Use RUN --mount=type=secret instead, which leaves nothing in the image.",
            "https://docs.docker.com/build/building/secrets/",
        ),
        "docker-pipe" => r(
            "low",
            "A script from the internet runs during the build ({})",
            "The build downloads a script and runs it without looking at it. Whoever controls that address controls the image.",
            "Download a fixed version, check its checksum and then run it, or install the tool from a package.",
            DOCKER_DOCS,
        ),
        "compose-privileged" | "k8s-privileged" => r(
            "high",
            "A container has full control of its host: {}",
            "A privileged container can reach every device and the kernel of the machine it runs on. Whoever breaks into it has the machine.",
            "Remove privileged and grant only the one capability it needs.",
            DOCKER_DOCS,
        ),
        "docker-socket" => r(
            "high",
            "A container can control Docker: {}",
            "The Docker socket is mounted into the container. Whoever breaks into it can start a container with the host's whole disk, which is the same as root on the host.",
            "Don't mount the socket. If a tool needs it, put a proxy in front that only allows reading.",
            DOCKER_DOCS,
        ),
        "host-namespace" => r(
            "moderate",
            "A container shares its host's network or processes: {}",
            "The container is not separated from the host: it can reach services that only listen on the host itself, or see its processes.",
            "Remove the host setting and publish only the ports that are needed.",
            K8S_DOCS,
        ),
        "capabilities" => r(
            "moderate",
            "A container has far-reaching rights: {}",
            "The added capability is close to root on the host.",
            "Remove it, or replace it with the narrowest capability that works.",
            DOCKER_DOCS,
        ),
        "compose-db-port" => r(
            "moderate",
            "A database port is open to the network: {}",
            "The port is published on every network interface, and Docker's rules go around most host firewalls. On a server the database can be reached from outside.",
            "Bind it to this computer (127.0.0.1:5432:5432), or remove the ports entry: services of one Compose file reach each other without it.",
            "https://docs.docker.com/engine/network/packet-filtering-firewalls/",
        ),
        "env-secret" => r(
            "moderate",
            "A password is written into the configuration: {}",
            "The value is in a file that git keeps, so everyone who can read the repository has it.",
            "Replace the value, then load it from an ignored .env file, a Kubernetes Secret that is not in git, or a secret store.",
            "https://docs.docker.com/compose/how-tos/use-secrets/",
        ),
        "k8s-host-path" => r(
            "high",
            "A pod can reach the disk of its node: {}",
            "The pod mounts a system folder of the machine it runs on. Whoever breaks into it can read credentials there or take over the node.",
            "Use a persistent volume, a ConfigMap or an emptyDir instead of hostPath.",
            K8S_DOCS,
        ),
        "k8s-root" => r(
            "low",
            "A pod may run as root: {}",
            "Neither the pod nor its containers ask for a user that is not root, so the image decides, and most images use root.",
            "Set securityContext.runAsNonRoot: true, and allowPrivilegeEscalation: false on each container.",
            K8S_DOCS,
        ),
        "k8s-secret" => r(
            "high",
            "A Kubernetes Secret is in the repository: {}",
            "A Secret is only encoded, not encrypted: everyone who can read the repository can read its values.",
            "Replace the values, remove the manifest, and use Sealed Secrets, SOPS or the External Secrets Operator.",
            "https://kubernetes.io/docs/concepts/security/secrets-good-practices/",
        ),
        "k8s-rbac" => r(
            "high",
            "A role may do everything in the cluster: {}",
            "The role allows every action on every resource. One stolen service account token of it is enough to take over the cluster.",
            "Name the resources and verbs the workload needs.",
            "https://kubernetes.io/docs/concepts/security/rbac-good-practices/",
        ),
        "k8s-public-db" => r(
            "high",
            "A database is reachable from outside the cluster: {}",
            "The service is a LoadBalancer or NodePort on a port that databases or administration use.",
            "Make it a ClusterIP service, and use kubectl port-forward or a VPN for access.",
            "https://kubernetes.io/docs/concepts/services-networking/service/",
        ),
        "k8s-ingress-tls" => r(
            "low",
            "An ingress has no TLS: {}",
            "Without a tls section the ingress may serve plain http, which others on the network path can read and change. TLS that a load balancer in front ends is not visible here.",
            "Add a tls section with a certificate, for example from cert-manager.",
            "https://kubernetes.io/docs/concepts/services-networking/ingress/#tls",
        ),
        "tf-public-bucket" => r(
            "high",
            "Storage is open to everyone: {}",
            "Anyone on the internet can read the files in it, and depending on the setting list or change them.",
            "Make it private and give access through a CDN or signed links. If its files are meant to be public, dismiss this and say so.",
            "https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html",
        ),
        "tf-public-block" => r(
            "moderate",
            "The protection against public storage is turned off: {}",
            "At least one of the four settings that stop a bucket from becoming public is off, so one wrong policy opens it.",
            "Set all four settings to true.",
            "https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html",
        ),
        "tf-open-admin" => r(
            "high",
            "A sensitive port is open to the internet: {}",
            "The rule lets every address (0.0.0.0/0) reach a port for administration or a database, or every port. Such ports are scanned all the time.",
            "Allow only your own addresses, or use a VPN, a bastion or the cloud's session manager.",
            "https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html",
        ),
        "tf-open-port" => r(
            "moderate",
            "A port is open to the internet: {}",
            "The rule lets every address (0.0.0.0/0) in on a port that is not the web's.",
            "Check that it is meant to be public. If not, allow only the addresses that need it.",
            "https://docs.aws.amazon.com/vpc/latest/userguide/security-group-rules.html",
        ),
        "tf-public-db" => r(
            "high",
            "A database is reachable from the internet: {}",
            "The database has a public address or lets every address in, so only its password protects it.",
            "Put it in a private network and turn public access off.",
            "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html",
        ),
        "tf-wildcard-iam" => r(
            "high",
            "A policy allows everything: {}",
            "It allows every action on every resource. Whoever gets hold of these credentials owns the whole account.",
            "Name the actions and resources that are needed. The cloud's access analyser can suggest them from what was used.",
            "https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html#grant-least-privilege",
        ),
        "tf-secret" => r(
            "high",
            "A secret is written into Terraform: {}",
            "The value is in the repository and in the state file, readable for everyone who can read either.",
            "Replace the value, then read it from a secret store or pass it as a sensitive variable.",
            TF_SECRETS,
        ),
        "tf-state" => r(
            "high",
            "The Terraform state is in the repository ({})",
            "The state holds every attribute of your infrastructure in plain text, database passwords and keys included.",
            "Move it to a remote backend with encryption, remove the file, add *.tfstate to .gitignore and replace the secrets in it.",
            "https://developer.hashicorp.com/terraform/language/state/sensitive-data",
        ),
        "tf-unencrypted" => r(
            "low",
            "A database is stored without encryption: {}",
            "Encryption at rest is not turned on, so a leaked snapshot or disk can be read.",
            "Set storage_encrypted = true. An existing database has to be restored from an encrypted snapshot.",
            "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Overview.Encryption.html",
        ),
        "tf-open-function" => r(
            "moderate",
            "A function can be called by anyone: {}",
            "Its address needs no sign-in, so the function itself has to check who calls it.",
            "Set authorization_type to AWS_IAM, or check that the function verifies its callers.",
            "https://docs.aws.amazon.com/lambda/latest/dg/urls-auth.html",
        ),
        _ => None,
    }
}

/// Whether a file is a test or an example, where an unsafe setting reaches nobody.
fn is_example(path: &str) -> bool {
    is_test(path) || path.to_lowercase().contains("example")
}

/// One risk per rule and thing it was found on, with every place. In tests and examples it counts as low.
pub fn risks(f: &Folder, add: &mut AddRisk) {
    let mut grouped: BTreeMap<(&str, &str), Vec<Place>> = BTreeMap::new();
    for i in &f.scan.threats.infra {
        grouped.entry((&i.rule, &i.what)).or_default().push(Place { path: i.path.clone(), line: i.line });
    }
    for ((id, what), places) in grouped {
        let Some(r) = rule(id) else { continue };
        let severity = if places.iter().all(|p| is_example(&p.path)) { "low" } else { r.severity };
        add("infra", format!("{id}:{}:{what}", places[0].path), severity, r.title.replace("{}", what), r.detail.into(), r.advice.into(), places, r.url.into());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    type Ran = (Vec<(&'static str, String, usize)>, Vec<(&'static str, String)>);

    /// (rule, what, line) of the findings, and (rule, what) of what is public on purpose.
    pub(super) fn run(find: fn(&str, &mut Found), text: &str) -> Ran {
        let mut f = Found::default();
        find(text, &mut f);
        assert!(f.issues.iter().all(|i| rule(i.0).is_some()), "every rule has a text");
        (f.issues, f.entries.into_iter().map(|e| (e.0, e.1)).collect())
    }

    #[test]
    fn tells_secrets_from_references_and_placeholders() {
        assert!(
            names_secret("DB_PASSWORD")
                && names_secret("apiKey") == names_secret("apikey")
                && names_secret("NPM_TOKEN")
                && names_secret("AWS_SECRET_ACCESS_KEY")
        );
        assert!(!names_secret("PASSWORD_FILE") && !names_secret("SECRET_ARN") && !names_secret("PORT") && !names_secret("TOKENIZER"));
        assert!(is_literal_secret("k3Jd93kfLs"));
        for v in ["${DB}", "$DB", "", "{{ .Values.x }}", "<fill in>", "changeme123", "postgres"] {
            assert!(!is_literal_secret(v), "{v}");
        }
    }

    #[test]
    fn groups_places_and_lowers_examples() {
        let mut t = Threats::default();
        read("main.tfstate", "{}", "infra/main.tfstate", false, false, &mut t);
        read("Dockerfile", "FROM node:22\n", "Dockerfile", true, false, &mut t);
        read("Dockerfile", "FROM node:22\n", "examples/a/Dockerfile", true, false, &mut t);
        t.infra.push(InfraIssue { rule: "tf-secret".into(), what: "a.b".into(), path: "examples/x.tf".into(), line: 1 });
        let f = Folder { scan: Scan { threats: t, ..Default::default() }, ..Default::default() };
        let mut got = vec![];
        risks(&f, &mut |kind, _, severity, title, _, _, places, _| got.push((kind, severity, title, places.len())));
        assert_eq!(
            got,
            [
                ("infra", "low", "The container runs as root (node:22)".to_string(), 2),
                ("infra", "low", "A secret is written into Terraform: a.b".to_string(), 1),
                ("infra", "high", "The Terraform state is in the repository (main.tfstate)".to_string(), 1),
            ]
        );
        assert!(is_watched("main.tf") && !is_watched("a.yaml"));
    }
}
