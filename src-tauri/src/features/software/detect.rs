//! Finds software of the catalog: app bundles, command line tools and the operating system on this computer, and
//! the files of a project that show it runs on a platform or service (Kubernetes manifests, Terraform providers,
//! deployment configurations, container images). Only reads and asks tools for their version.
use super::catalog::{CATALOG, Entry};
use crate::shared::model::{FoundProduct, ImageUse, ProductUse};
use crate::shared::tools;
use regex::Regex;
use serde_json::Value;
use std::path::Path;
use std::sync::LazyLock;
use std::time::Duration;

static VERSION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\d+\.\d+(?:\.\d+)?").unwrap());
/// How long a tool may take to say its version.
const CLI_LIMIT: Duration = Duration::from_secs(8);

/// The first version number in a tool's output, such as `27.1.1` in "Docker version 27.1.1, build 6312585".
pub fn version_in(text: &str) -> Option<String> {
    VERSION.find(text).map(|m| m.as_str().to_string())
}

/// The version a product's command printed, or None when the output is not about the product. macOS ships
/// LibreSSL as `openssl`, which is not OpenSSL.
pub fn cli_version(e: &Entry, output: &str) -> Option<String> {
    if e.id == "openssl" && !output.trim_start().starts_with("OpenSSL") {
        return None;
    }
    version_in(output)
}

/// Everything of the catalog found on this computer: app bundles with their version, then command line tools.
pub async fn computer(home: Option<&Path>) -> Vec<FoundProduct> {
    let mut found = apps(home).await;
    if cfg!(target_os = "macos")
        && let Ok(out) = tools::output("sw_vers", &["-productVersion"], Path::new("/"), CLI_LIMIT).await
        && let Some(v) = version_in(&out)
    {
        found.push(FoundProduct { id: "macos".into(), version: v, place: "sw_vers".into() });
    }
    let jobs = CATALOG.iter().filter_map(|e| {
        let (cmd, args) = e.cli?;
        tools::find(cmd)?;
        Some(async move {
            let text = run(cmd, args).await?;
            Some(FoundProduct { id: e.id.into(), version: cli_version(e, &text)?, place: cmd.into() })
        })
    });
    for f in futures::future::join_all(jobs).await.into_iter().flatten() {
        // The app's own version says more than its command line tool's.
        if !found.iter().any(|x| x.id == f.id) {
            found.push(f);
        }
    }
    found.sort_by(|a, b| a.id.cmp(&b.id));
    found
}

/// What a command printed on both outputs: some tools, such as ssh and java, write their version to stderr.
async fn run(cmd: &str, args: &[&str]) -> Option<String> {
    let child = tools::command(cmd, args, Path::new("/")).ok()?.spawn().ok()?;
    let out = tokio::time::timeout(CLI_LIMIT, child.wait_with_output()).await.ok()?.ok()?;
    Some(format!("{}\n{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr)))
}

/// App bundles of the catalog in /Applications and ~/Applications, with the version their Info.plist gives.
async fn apps(home: Option<&Path>) -> Vec<FoundProduct> {
    if !cfg!(target_os = "macos") {
        return vec![];
    }
    let dirs = [Some(Path::new("/Applications").to_path_buf()), home.map(|h| h.join("Applications"))];
    let mut out = vec![];
    for e in CATALOG {
        let Some(bundle) = e.apps.iter().flat_map(|a| dirs.iter().flatten().map(move |d| d.join(a))).find(|p| p.is_dir()) else {
            continue;
        };
        let plist = bundle.join("Contents/Info.plist");
        let args = ["-extract", "CFBundleShortVersionString", "raw", "-o", "-", &plist.to_string_lossy()].map(str::to_string);
        let version = tools::output("plutil", &args, Path::new("/"), CLI_LIMIT).await.ok().and_then(|v| version_in(&v)).unwrap_or_default();
        out.push(FoundProduct { id: e.id.into(), version, place: bundle.to_string_lossy().into_owned() });
    }
    out
}

/// Kinds of Kubernetes objects; a YAML file that declares one is a manifest.
const KINDS: &[&str] =
    &["Deployment", "StatefulSet", "DaemonSet", "Service", "Ingress", "CronJob", "Job", "Pod", "ConfigMap", "Namespace", "HelmRelease", "Kustomization"];

/// Notes the products a project file shows the project uses.
pub fn file(name: &str, rel: &str, text: &str, out: &mut Vec<ProductUse>) {
    let mut add = |id: &str| {
        if !out.iter().any(|u| u.id == id) {
            out.push(ProductUse { id: id.into(), path: rel.into() });
        }
    };
    let lower = name.to_lowercase();
    match lower.as_str() {
        "chart.yaml" => {
            add("helm");
            add("kubernetes");
        }
        "kustomization.yaml" | "kustomization.yml" => add("kubernetes"),
        ".gitlab-ci.yml" => add("gitlab"),
        "jenkinsfile" => add("jenkins"),
        "vercel.json" => add("vercel"),
        "netlify.toml" => add("netlify"),
        "firebase.json" => add("firebase"),
        "fly.toml" => add("fly"),
        "wrangler.toml" | "wrangler.json" | "wrangler.jsonc" => add("cloudflare"),
        "serverless.yml" | "serverless.yaml" | "cdk.json" | "samconfig.toml" => add("aws"),
        "nginx.conf" => add("nginx"),
        ".nvmrc" | ".node-version" => add("nodejs"),
        ".tool-versions" if text.lines().any(|l| matches!(l.split_whitespace().next(), Some("nodejs" | "node"))) => add("nodejs"),
        "package.json" if serde_json::from_str::<Value>(text).is_ok_and(|v| v["engines"]["node"].is_string()) => add("nodejs"),
        _ => {}
    }
    if rel.starts_with(".github/workflows/") {
        add("github");
    }
    if rel.ends_with("supabase/config.toml") {
        add("supabase");
    }
    if lower.ends_with(".tf") {
        add("terraform");
        for (provider, id) in
            [("aws", "aws"), ("azurerm", "azure"), ("google", "gcp"), ("cloudflare", "cloudflare"), ("vault", "vault"), ("kubernetes", "kubernetes")]
        {
            if text.contains(&format!("provider \"{provider}\""))
                || text.contains(&format!("hashicorp/{provider}\""))
                || text.contains(&format!("/{provider}\""))
            {
                add(id);
            }
        }
    }
    if (lower.ends_with(".yaml") || lower.ends_with(".yml")) && text.contains("apiVersion:") {
        let declares = text.lines().filter_map(|l| l.trim().strip_prefix("kind:")).any(|k| KINDS.contains(&k.trim().trim_matches(['"', '\''])));
        if declares {
            add("kubernetes");
        }
    }
}

/// Images whose name says the product they run, such as `postgres:16` or `grafana/grafana`.
const IMAGES: &[(&str, &str)] = &[
    ("node", "nodejs"),
    ("postgres", "postgresql"),
    ("redis", "redis"),
    ("nginx", "nginx"),
    ("httpd", "apache-httpd"),
    ("grafana", "grafana"),
    ("jenkins", "jenkins"),
    ("gitlab", "gitlab"),
    ("vault", "vault"),
    ("ollama", "ollama"),
];

/// Notes the products the project's container images run, and Docker itself when it builds or runs any.
pub fn images(images: &[ImageUse], out: &mut Vec<ProductUse>) {
    for i in images {
        if !out.iter().any(|u| u.id == "docker") {
            out.push(ProductUse { id: "docker".into(), path: i.path.clone() });
        }
        let name = i.image.split(['@', ':']).next().unwrap_or_default();
        let last = name.rsplit('/').next().unwrap_or_default();
        if let Some((_, id)) = IMAGES.iter().find(|(image, _)| last == *image)
            && !out.iter().any(|u| u.id == *id)
        {
            out.push(ProductUse { id: (*id).into(), path: i.path.clone() });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::software::catalog::get;

    #[test]
    fn reads_the_version_tools_print() {
        assert_eq!(version_in("Docker version 27.1.1, build 6312585").as_deref(), Some("27.1.1"));
        assert_eq!(version_in("Client Version: v1.30.2\nKustomize Version: v5.0.4").as_deref(), Some("1.30.2"));
        assert_eq!(version_in("OpenSSH_9.7p1, LibreSSL 3.3.6").as_deref(), Some("9.7"));
        assert_eq!(version_in("no number"), None);
        let openssl = get("openssl").unwrap();
        assert_eq!(cli_version(openssl, "LibreSSL 3.3.6"), None);
        assert_eq!(cli_version(openssl, "OpenSSL 3.3.1 4 Jun 2024").as_deref(), Some("3.3.1"));
    }

    #[test]
    fn recognises_platforms_and_services_in_project_files() {
        let mut out = vec![];
        file("deploy.yaml", "k8s/deploy.yaml", "apiVersion: apps/v1\nkind: Deployment\n", &mut out);
        file("values.yaml", "chart/values.yaml", "apiVersion: none\nreplicas: 2\n", &mut out);
        file("main.tf", "infra/main.tf", "provider \"aws\" {\n  region = \"eu-west-1\"\n}\n", &mut out);
        file("Chart.yaml", "chart/Chart.yaml", "name: shop\n", &mut out);
        file("ci.yml", ".github/workflows/ci.yml", "on: push\n", &mut out);
        file("vercel.json", "vercel.json", "{}", &mut out);
        let ids: Vec<_> = out.iter().map(|u| (u.id.as_str(), u.path.as_str())).collect();
        assert_eq!(
            ids,
            [
                ("kubernetes", "k8s/deploy.yaml"),
                ("terraform", "infra/main.tf"),
                ("aws", "infra/main.tf"),
                ("helm", "chart/Chart.yaml"),
                ("github", ".github/workflows/ci.yml"),
                ("vercel", "vercel.json")
            ]
        );
    }

    #[test]
    fn recognises_node_where_a_project_says_it_runs_on_it() {
        let uses = |name: &str, text: &str| {
            let mut out = vec![];
            file(name, name, text, &mut out);
            out.iter().any(|u| u.id == "nodejs")
        };
        assert!(uses(".nvmrc", "lts/*\n") && uses(".node-version", "22.4.0\n"));
        assert!(uses(".tool-versions", "python 3.12\nnodejs 22.4.0\n") && !uses(".tool-versions", "python 3.12\n"));
        assert!(uses("package.json", r#"{"engines": {"node": ">=22"}}"#));
        // A package.json alone may belong to Bun, Deno or a page without a server.
        assert!(!uses("package.json", r#"{"name": "shop"}"#) && !uses("package.json", "{"));
        assert_eq!(cli_version(get("nodejs").unwrap(), "v22.4.0\n").as_deref(), Some("22.4.0"));
    }

    #[test]
    fn recognises_what_container_images_run() {
        let mut out = vec![];
        let used = |image: &str| ImageUse { image: image.into(), path: "compose.yaml".into(), line: 3 };
        images(&[used("postgres:16-alpine"), used("docker.io/grafana/grafana:11.1.0"), used("node:22")], &mut out);
        let ids: Vec<_> = out.iter().map(|u| u.id.as_str()).collect();
        assert_eq!(ids, ["docker", "postgresql", "grafana", "nodejs"]);
    }
}
