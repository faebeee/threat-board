//! The service radar: which outside services a folder relies on, and whether they are healthy.
//!
//! Detection only reads files inside the folder (never real `.env` files). Health comes from the
//! providers' public Statuspage feeds and from optional HTTP checks the user adds.
use crate::model::*;
use crate::scan;
use ignore::WalkBuilder;
use reqwest::Client;
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::time::Duration;

pub const RINGS: [&str; 3] = ["code", "runs", "ships"];
pub const CATEGORIES: [&str; 8] = ["observability", "messaging", "payments", "data", "hosting", "ci", "auth", "ai"];

pub struct Entry {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub ring: &'static str,
    /// Base URL of a Statuspage-compatible status page.
    pub status: Option<&'static str>,
    /// Only this component of the status page counts (for pages shared by several products).
    pub component: Option<&'static str>,
    /// Package names; a trailing `/` or `-` matches as a prefix.
    pub packages: &'static [&'static str],
    /// Paths relative to the folder; a trailing `/` matches a directory, a `*` anything after the prefix.
    pub files: &'static [&'static str],
    /// Variable names in example env files.
    pub env: &'static [&'static str],
    /// Host of a git remote.
    pub remote: Option<&'static str>,
    /// Detected when the folder has a lockfile of this ecosystem.
    pub ecosystem: Option<&'static str>,
}

const fn e(id: &'static str, name: &'static str, category: &'static str, ring: &'static str, status: Option<&'static str>) -> Entry {
    Entry { id, name, category, ring, status, component: None, packages: &[], files: &[], env: &[], remote: None, ecosystem: None }
}

pub static CATALOG: &[Entry] = &[
    // Observability
    Entry {
        packages: &["@sentry/", "sentry-sdk", "sentry", "github.com/getsentry/sentry-go"],
        files: &["sentry.properties", "sentry.client.config*", "sentry.server.config*", "sentry.edge.config*", "instrumentation.ts"],
        env: &["SENTRY_DSN", "NEXT_PUBLIC_SENTRY_DSN", "SENTRY_AUTH_TOKEN"],
        ..e("sentry", "Sentry", "observability", "code", Some("https://status.sentry.io"))
    },
    Entry { packages: &["dd-trace", "@datadog/", "datadog-", "ddtrace"], env: &["DD_API_KEY", "DATADOG_API_KEY"], ..e("datadog", "Datadog", "observability", "code", None) },
    Entry { packages: &["newrelic", "@newrelic/"], env: &["NEW_RELIC_LICENSE_KEY"], ..e("newrelic", "New Relic", "observability", "code", Some("https://status.newrelic.com")) },
    Entry { packages: &["@grafana/faro-"], ..e("grafana", "Grafana Cloud", "observability", "code", Some("https://status.grafana.com")) },
    Entry { packages: &["rollbar"], env: &["ROLLBAR_ACCESS_TOKEN"], ..e("rollbar", "Rollbar", "observability", "code", Some("https://status.rollbar.com")) },
    Entry { packages: &["logrocket"], ..e("logrocket", "LogRocket", "observability", "code", Some("https://status.logrocket.com")) },
    Entry { packages: &["@bugsnag/"], ..e("bugsnag", "Bugsnag", "observability", "code", Some("https://bugsnag.status.smartbear.com")) },
    Entry { packages: &["posthog-js", "posthog-node", "posthog"], env: &["NEXT_PUBLIC_POSTHOG_KEY", "POSTHOG_API_KEY"], ..e("posthog", "PostHog", "observability", "code", None) },
    Entry { packages: &["@segment/", "analytics-node"], ..e("segment", "Segment", "observability", "code", Some("https://status.segment.com")) },
    Entry { packages: &["@launchdarkly/", "launchdarkly-"], ..e("launchdarkly", "LaunchDarkly", "observability", "code", Some("https://status.launchdarkly.com")) },
    Entry { packages: &["statsig-", "@statsig/"], ..e("statsig", "Statsig", "observability", "code", Some("https://status.statsig.com")) },
    // Messaging & email
    Entry { packages: &["resend"], env: &["RESEND_API_KEY"], ..e("resend", "Resend", "messaging", "code", Some("https://resend-status.com")) },
    Entry { packages: &["@sendgrid/", "sendgrid"], env: &["SENDGRID_API_KEY"], ..e("sendgrid", "SendGrid", "messaging", "code", Some("https://status.sendgrid.com")) },
    Entry { packages: &["twilio"], env: &["TWILIO_AUTH_TOKEN"], ..e("twilio", "Twilio", "messaging", "code", Some("https://status.twilio.com")) },
    Entry { packages: &["mailgun.js", "mailgun"], env: &["MAILGUN_API_KEY"], ..e("mailgun", "Mailgun", "messaging", "code", Some("https://status.mailgun.com")) },
    Entry { packages: &["postmark"], env: &["POSTMARK_API_TOKEN"], ..e("postmark", "Postmark", "messaging", "code", None) },
    Entry { packages: &["pusher", "pusher-js"], ..e("pusher", "Pusher", "messaging", "code", Some("https://status.pusher.com")) },
    Entry { packages: &["@slack/"], ..e("slack", "Slack API", "messaging", "code", None) },
    // Payments & commerce
    Entry { packages: &["stripe", "@stripe/", "github.com/stripe/stripe-go"], env: &["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"], ..e("stripe", "Stripe", "payments", "code", None) },
    Entry { packages: &["@paddle/"], env: &["PADDLE_API_KEY"], ..e("paddle", "Paddle", "payments", "code", None) },
    Entry { packages: &["@shopify/"], ..e("shopify", "Shopify", "payments", "code", Some("https://www.shopifystatus.com")) },
    Entry { packages: &["@lemonsqueezy/"], ..e("lemonsqueezy", "Lemon Squeezy", "payments", "code", None) },
    // Data
    Entry { packages: &["@supabase/", "supabase"], files: &["supabase/config.toml"], env: &["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"], ..e("supabase", "Supabase", "data", "runs", Some("https://status.supabase.com")) },
    Entry { packages: &["@upstash/"], env: &["UPSTASH_REDIS_REST_URL"], ..e("upstash", "Upstash", "data", "runs", Some("https://status.upstash.com")) },
    Entry { packages: &["@planetscale/"], ..e("planetscale", "PlanetScale", "data", "runs", Some("https://www.planetscalestatus.com")) },
    Entry { packages: &["@neondatabase/"], ..e("neon", "Neon", "data", "runs", None) },
    Entry { packages: &["algoliasearch", "@algolia/"], ..e("algolia", "Algolia", "data", "runs", Some("https://status.algolia.com")) },
    Entry { packages: &["@pinecone-database/", "pinecone-client", "pinecone"], ..e("pinecone", "Pinecone", "data", "runs", Some("https://status.pinecone.io")) },
    Entry { packages: &["firebase", "firebase-admin", "firebase-functions"], files: &["firebase.json", ".firebaserc"], ..e("firebase", "Firebase", "data", "runs", None) },
    Entry { packages: &["contentful"], ..e("contentful", "Contentful", "data", "runs", Some("https://www.contentfulstatus.com")) },
    Entry { packages: &["@sanity/", "sanity"], ..e("sanity", "Sanity", "data", "runs", Some("https://www.sanity-status.com")) },
    Entry { packages: &["@convex-dev/", "convex"], ..e("convex", "Convex", "data", "runs", None) },
    e("mongodb", "MongoDB Atlas", "data", "runs", Some("https://status.mongodb.com")),
    e("redis", "Redis Cloud", "data", "runs", Some("https://status.redis.io")),
    e("elastic", "Elastic Cloud", "data", "runs", Some("https://status.elastic.co")),
    // Hosting & edge
    Entry { packages: &["@vercel/"], files: &["vercel.json", ".vercel/project.json"], ..e("vercel", "Vercel", "hosting", "runs", Some("https://www.vercel-status.com")) },
    Entry { packages: &["wrangler", "@cloudflare/"], files: &["wrangler.toml", "wrangler.json", "wrangler.jsonc"], env: &["CLOUDFLARE_API_TOKEN"], ..e("cloudflare", "Cloudflare", "hosting", "runs", Some("https://www.cloudflarestatus.com")) },
    Entry { packages: &["@netlify/", "netlify-cli"], files: &["netlify.toml"], ..e("netlify", "Netlify", "hosting", "runs", Some("https://www.netlifystatus.com")) },
    Entry { files: &["fly.toml"], ..e("fly", "Fly.io", "hosting", "runs", Some("https://status.flyio.net")) },
    Entry { files: &["render.yaml"], ..e("render", "Render", "hosting", "runs", Some("https://status.render.com")) },
    Entry { files: &["railway.json", "railway.toml"], ..e("railway", "Railway", "hosting", "runs", None) },
    Entry { files: &[".do/app.yaml"], ..e("digitalocean", "DigitalOcean", "hosting", "runs", Some("https://status.digitalocean.com")) },
    Entry {
        packages: &["aws-sdk", "@aws-sdk/", "boto3", "github.com/aws/aws-sdk-go", "github.com/aws/aws-sdk-go-v2", "aws-cdk-lib"],
        files: &["serverless.yml", "serverless.yaml", "samconfig.toml", "cdk.json", "amplify.yml"],
        env: &["AWS_ACCESS_KEY_ID", "AWS_REGION"],
        ..e("aws", "AWS", "hosting", "runs", None)
    },
    Entry { packages: &["@google-cloud/", "google-cloud-"], files: &["app.yaml", "cloudbuild.yaml"], ..e("gcp", "Google Cloud", "hosting", "runs", None) },
    Entry { packages: &["@azure/", "azure-"], files: &["azure.yaml"], ..e("azure", "Azure", "hosting", "runs", None) },
    // Code & CI
    Entry { remote: Some("github.com"), component: Some("Git Operations"), ..e("github", "GitHub", "ci", "ships", Some("https://www.githubstatus.com")) },
    Entry { files: &[".github/workflows/"], component: Some("Actions"), ..e("github-actions", "GitHub Actions", "ci", "ships", Some("https://www.githubstatus.com")) },
    Entry { remote: Some("gitlab.com"), files: &[".gitlab-ci.yml"], ..e("gitlab", "GitLab", "ci", "ships", None) },
    Entry { remote: Some("bitbucket.org"), files: &["bitbucket-pipelines.yml"], ..e("bitbucket", "Bitbucket", "ci", "ships", Some("https://bitbucket.status.atlassian.com")) },
    Entry { files: &[".circleci/config.yml"], ..e("circleci", "CircleCI", "ci", "ships", Some("https://status.circleci.com")) },
    Entry { ecosystem: Some("npm"), ..e("npm", "npm registry", "ci", "ships", Some("https://status.npmjs.org")) },
    Entry { ecosystem: Some("PyPI"), ..e("pypi", "PyPI", "ci", "ships", Some("https://status.python.org")) },
    Entry { ecosystem: Some("crates.io"), ..e("crates", "crates.io", "ci", "ships", None) },
    Entry { files: &["Dockerfile", "docker-compose.yml", "compose.yaml"], ..e("docker", "Docker Hub", "ci", "ships", Some("https://www.dockerstatus.com")) },
    // Auth & identity
    Entry { packages: &["@clerk/"], env: &["CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"], ..e("clerk", "Clerk", "auth", "code", Some("https://status.clerk.com")) },
    Entry { packages: &["auth0", "@auth0/"], env: &["AUTH0_SECRET", "AUTH0_DOMAIN"], ..e("auth0", "Auth0", "auth", "code", None) },
    Entry { packages: &["@workos-inc/"], env: &["WORKOS_API_KEY"], ..e("workos", "WorkOS", "auth", "code", None) },
    // AI
    Entry { packages: &["openai", "@ai-sdk/openai"], env: &["OPENAI_API_KEY"], ..e("openai", "OpenAI", "ai", "code", Some("https://status.openai.com")) },
    Entry { packages: &["@anthropic-ai/sdk", "anthropic", "@ai-sdk/anthropic"], env: &["ANTHROPIC_API_KEY"], ..e("anthropic", "Anthropic", "ai", "code", Some("https://status.claude.com")) },
    Entry { packages: &["@huggingface/", "huggingface-hub", "huggingface_hub"], ..e("huggingface", "Hugging Face", "ai", "code", None) },
];

pub fn entry(id: &str) -> Option<&'static Entry> {
    CATALOG.iter().find(|c| c.id == id)
}

fn package_matches(pattern: &str, name: &str) -> bool {
    let name = name.to_lowercase();
    if pattern.ends_with('/') || pattern.ends_with('-') { name.starts_with(pattern) } else { name == pattern }
}

fn file_matches(pattern: &str, rel: &str) -> bool {
    if let Some(dir) = pattern.strip_suffix('/') {
        rel.starts_with(&format!("{dir}/")) || rel.contains(&format!("/{dir}/"))
    } else if let Some(prefix) = pattern.strip_suffix('*') {
        let base = rel.rsplit('/').next().unwrap_or(rel);
        base.starts_with(prefix)
    } else if pattern.contains('/') {
        rel == pattern || rel.ends_with(&format!("/{pattern}"))
    } else {
        rel.rsplit('/').next() == Some(pattern)
    }
}

fn is_example_env(name: &str) -> bool {
    name.starts_with(".env") && [".example", ".sample", ".template", ".dist"].iter().any(|s| name.ends_with(s))
}

/// Finds services from installed packages, config files, the git remote and example env files.
pub fn detect(root: &Path, packages: &[Installed], lockfiles: &[Lockfile]) -> Vec<Detected> {
    let mut found: BTreeMap<&'static str, Vec<String>> = BTreeMap::new();
    let mut add = |id: &'static str, evidence: String| {
        let list = found.entry(id).or_default();
        if !list.contains(&evidence) && list.len() < 6 {
            list.push(evidence);
        }
    };

    for p in packages {
        for c in CATALOG {
            if c.packages.iter().any(|pat| package_matches(pat, &p.name)) {
                add(c.id, format!("{} in {}", p.name, p.lockfile));
            }
        }
    }
    for l in lockfiles {
        for c in CATALOG.iter().filter(|c| c.ecosystem == Some(l.ecosystem.as_str())) {
            add(c.id, l.path.clone());
        }
    }

    let walker = WalkBuilder::new(root)
        .hidden(false)
        .parents(false)
        .max_depth(Some(5))
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            e.depth() == 0 || !e.file_type().is_some_and(|t| t.is_dir()) || !(scan::is_skipped(&name) || name == ".git")
        })
        .build();
    for entry in walker.flatten().filter(|e| e.file_type().is_some_and(|t| t.is_file())) {
        let Ok(rel) = entry.path().strip_prefix(root) else { continue };
        let rel = rel.to_string_lossy().replace('\\', "/");
        let name = entry.file_name().to_string_lossy();
        for c in CATALOG {
            if c.files.iter().any(|pat| file_matches(pat, &rel)) {
                add(c.id, rel.clone());
            }
        }
        if is_example_env(&name) && let Ok(text) = std::fs::read_to_string(entry.path()) {
            for line in text.lines() {
                let var = line.trim().trim_start_matches("export ").split('=').next().unwrap_or("").trim();
                for c in CATALOG.iter().filter(|c| c.env.contains(&var)) {
                    add(c.id, format!("{var} in {rel}"));
                }
            }
        }
    }

    if let Ok(config) = std::fs::read_to_string(root.join(".git/config")) {
        for line in config.lines().filter(|l| l.trim_start().starts_with("url")) {
            for c in CATALOG.iter().filter(|c| c.remote.is_some_and(|h| line.contains(h))) {
                add(c.id, "git remote".into());
            }
        }
    }

    found.into_iter().map(|(id, evidence)| Detected { id: id.into(), evidence }).collect()
}

// ---------- health ----------

/// What is polled: a status page (optionally one component of it) or a plain URL.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Probe {
    Page { base: String, component: Option<String> },
    Url(String),
}

impl Probe {
    pub fn key(&self) -> String {
        match self {
            Probe::Page { base, component: None } => format!("page:{base}"),
            Probe::Page { base, component: Some(c) } => format!("page:{base}#{c}"),
            Probe::Url(u) => format!("url:{u}"),
        }
    }
}

pub fn normal_page(url: &str) -> String {
    url.trim().trim_end_matches('/').trim_end_matches("/api/v2/summary.json").trim_end_matches('/').to_string()
}

/// Polls every probe; status pages shared by several probes are downloaded once.
pub async fn poll(http: &Client, probes: Vec<Probe>) -> HashMap<String, Health> {
    let mut pages: HashMap<String, Vec<Probe>> = HashMap::new();
    let mut urls = vec![];
    for p in probes {
        match &p {
            Probe::Page { base, .. } => pages.entry(base.clone()).or_default().push(p),
            Probe::Url(_) => urls.push(p),
        }
    }
    let page_jobs = pages.into_iter().map(|(base, probes)| async move {
        let result = fetch_summary(http, &base).await;
        probes.into_iter().map(|p| {
            let comp = match &p { Probe::Page { component, .. } => component.clone(), _ => None };
            let health = match &result {
                Ok(v) => from_summary(v, comp.as_deref()),
                Err(e) => Health { state: "unknown".into(), error: Some(e.clone()), checked: now(), ..Default::default() },
            };
            (p.key(), health)
        }).collect::<Vec<_>>()
    });
    let url_jobs = urls.into_iter().map(|p| async move {
        let Probe::Url(u) = &p else { unreachable!() };
        (p.key(), check_url(http, u).await)
    });
    let (pages, urls) = futures::future::join(futures::future::join_all(page_jobs), futures::future::join_all(url_jobs)).await;
    pages.into_iter().flatten().chain(urls).collect()
}

async fn fetch_summary(http: &Client, base: &str) -> Result<Value, String> {
    let url = format!("{base}/api/v2/summary.json");
    let res = http.get(&url).timeout(Duration::from_secs(15)).send().await.map_err(|e| format!("status page unreachable ({e})"))?;
    if !res.status().is_success() {
        return Err(format!("status page answered {}", res.status().as_u16()));
    }
    res.json::<Value>().await.map_err(|_| "status page did not return a status feed".into())
}

fn rank(state: &str) -> u8 {
    match state {
        "incident" => 3,
        "degraded" => 2,
        "operational" => 1,
        _ => 0,
    }
}

fn component_state(status: &str) -> &'static str {
    match status {
        "operational" => "operational",
        "degraded_performance" | "under_maintenance" => "degraded",
        "partial_outage" | "major_outage" => "incident",
        _ => "unknown",
    }
}

pub fn from_summary(v: &Value, component: Option<&str>) -> Health {
    let s = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    let mut incidents = vec![];
    for i in v.get("incidents").and_then(Value::as_array).into_iter().flatten() {
        let components: Vec<String> = i
            .get("components")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .map(|c| s(c, "name"))
            .collect();
        if let Some(want) = component
            && !components.iter().any(|c| c.eq_ignore_ascii_case(want))
        {
            continue;
        }
        incidents.push(Incident {
            name: s(i, "name"),
            stage: s(i, "status"),
            impact: s(i, "impact"),
            started: s(i, "started_at"),
            url: s(i, "shortlink"),
            components,
        });
    }
    let (mut state, mut description) = match component {
        Some(want) => v
            .get("components")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .find(|c| s(c, "name").eq_ignore_ascii_case(want))
            .map(|c| {
                let st = s(c, "status");
                (component_state(&st).to_string(), st.replace('_', " "))
            })
            .unwrap_or(("unknown".into(), format!("{want} is not listed on the status page"))),
        None => {
            let status = v.get("status").cloned().unwrap_or_default();
            let st = match s(&status, "indicator").as_str() {
                "none" => "operational",
                "minor" | "maintenance" => "degraded",
                "major" | "critical" => "incident",
                _ => "unknown",
            };
            (st.to_string(), s(&status, "description"))
        }
    };
    // An open major incident outranks a component that still says operational.
    for i in &incidents {
        let st = if matches!(i.impact.as_str(), "major" | "critical") { "incident" } else { "degraded" };
        if rank(st) > rank(&state) {
            state = st.into();
            description = i.name.clone();
        }
    }
    Health { state, description, incidents, checked: now(), ok_at: now(), error: None, last_known: None }
}

async fn check_url(http: &Client, url: &str) -> Health {
    match http.get(url).timeout(Duration::from_secs(10)).send().await {
        Ok(r) if r.status().is_success() => Health {
            state: "operational".into(),
            description: format!("Answered {}", r.status().as_u16()),
            checked: now(),
            ok_at: now(),
            ..Default::default()
        },
        Ok(r) => Health {
            state: "degraded".into(),
            description: format!("Health check answered {}", r.status().as_u16()),
            checked: now(),
            ok_at: now(),
            ..Default::default()
        },
        Err(e) => Health {
            state: "incident".into(),
            description: "Health check got no answer".into(),
            error: Some(crate::intel::explain(e)),
            checked: now(),
            ok_at: now(),
            ..Default::default()
        },
    }
}

/// Combines a status page result and a health check result into the worse of the two.
pub fn combine(a: Option<&Health>, b: Option<&Health>) -> Option<Health> {
    match (a, b) {
        (Some(a), Some(b)) => Some(if rank(&b.state) > rank(&a.state) { b.clone() } else { a.clone() }),
        (Some(x), None) | (None, Some(x)) => Some(x.clone()),
        (None, None) => None,
    }
}

// ---------- what the UI gets ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogView {
    id: &'static str,
    name: &'static str,
    category: &'static str,
    ring: &'static str,
    status_page: Option<&'static str>,
}

pub fn catalog() -> Vec<CatalogView> {
    let mut list: Vec<CatalogView> = CATALOG
        .iter()
        .map(|c| CatalogView { id: c.id, name: c.name, category: c.category, ring: c.ring, status_page: c.status })
        .collect();
    list.sort_by_key(|c| c.name.to_lowercase());
    list
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceView {
    pub key: String,
    pub folder_id: String,
    pub id: String,
    pub name: String,
    pub category: String,
    pub ring: String,
    /// detected | custom
    pub origin: String,
    pub hidden: bool,
    pub evidence: Vec<String>,
    pub role: String,
    pub status_page: Option<String>,
    pub check_url: Option<String>,
    pub count_mentions: bool,
    pub health: Option<Health>,
}

/// Every service on each folder's radar: detected ones with any user edits applied, then added ones.
pub fn services(s: &State) -> Vec<ServiceView> {
    let mut out = vec![];
    for f in &s.folders {
        for d in &f.scan.services {
            let Some(c) = entry(&d.id) else { continue };
            let key = format!("{}|{}", f.id, d.id);
            let edit = s.service_edits.get(&key);
            let check_url = edit.and_then(|e| e.check_url.clone());
            out.push(ServiceView {
                key: key.clone(),
                folder_id: f.id.clone(),
                id: d.id.clone(),
                name: c.name.into(),
                category: c.category.into(),
                ring: edit.and_then(|e| e.ring.clone()).unwrap_or_else(|| c.ring.into()),
                origin: "detected".into(),
                hidden: s.hidden_services.contains(&key),
                evidence: d.evidence.clone(),
                role: edit.map(|e| e.role.clone()).unwrap_or_default(),
                status_page: c.status.map(str::to_string),
                check_url: check_url.clone(),
                count_mentions: edit.is_none_or(|e| e.count_mentions),
                health: health_of(s, c.status.map(str::to_string), c.component, check_url),
            });
        }
        for c in s.custom_services.iter().filter(|c| c.folder_id == f.id) {
            let base = c.catalog_id.as_deref().and_then(entry);
            let page = c.status_page.clone().or_else(|| base.and_then(|b| b.status.map(str::to_string)));
            out.push(ServiceView {
                key: format!("{}|{}", f.id, c.id),
                folder_id: f.id.clone(),
                id: c.id.clone(),
                name: c.name.clone(),
                category: c.category.clone(),
                ring: c.ring.clone(),
                origin: "custom".into(),
                hidden: false,
                evidence: vec![],
                role: c.role.clone(),
                status_page: page.clone(),
                check_url: c.check_url.clone(),
                count_mentions: c.count_mentions,
                health: health_of(s, page, base.and_then(|b| b.component), c.check_url.clone()),
            });
        }
    }
    out
}

fn health_of(s: &State, page: Option<String>, component: Option<&str>, url: Option<String>) -> Option<Health> {
    let page = page.map(|p| Probe::Page { base: normal_page(&p), component: component.map(str::to_string) }.key());
    let url = url.map(|u| Probe::Url(u).key());
    combine(page.and_then(|k| s.health.get(&k)), url.and_then(|k| s.health.get(&k)))
}

/// Everything that needs polling for the services currently on any radar.
pub fn probes(s: &State) -> Vec<Probe> {
    let mut out: Vec<Probe> = vec![];
    for v in services(s).into_iter().filter(|v| !v.hidden) {
        let component = entry(&v.id)
            .or_else(|| s.custom_services.iter().find(|c| c.id == v.id).and_then(|c| c.catalog_id.as_deref()).and_then(entry))
            .and_then(|c| c.component)
            .map(str::to_string);
        if let Some(p) = v.status_page {
            let probe = Probe::Page { base: normal_page(&p), component };
            if !out.contains(&probe) {
                out.push(probe);
            }
        }
        if let Some(u) = v.check_url {
            let probe = Probe::Url(u);
            if !out.contains(&probe) {
                out.push(probe);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_packages_and_files() {
        assert!(package_matches("@sentry/", "@sentry/nextjs"));
        assert!(!package_matches("stripe", "stripe-mock"));
        assert!(package_matches("launchdarkly-", "launchdarkly-node-server-sdk"));
        assert!(file_matches(".github/workflows/", ".github/workflows/ci.yml"));
        assert!(file_matches("sentry.client.config*", "apps/web/sentry.client.config.ts"));
        assert!(file_matches("supabase/config.toml", "supabase/config.toml"));
        assert!(!file_matches("fly.toml", "notfly.toml"));
        assert!(is_example_env(".env.example"));
        assert!(!is_example_env(".env"));
        assert!(!is_example_env(".env.local"));
    }

    #[test]
    fn reads_statuspage_summaries() {
        let v: Value = serde_json::json!({
            "status": {"indicator": "minor", "description": "Partially Degraded Service"},
            "components": [{"name": "Actions", "status": "partial_outage"}, {"name": "Git Operations", "status": "operational"}],
            "incidents": [{"name": "Delayed job starts", "status": "investigating", "impact": "minor",
                "started_at": "2026-12-17T10:00:00Z", "shortlink": "https://stspg.io/x", "components": [{"name": "Actions"}]}]
        });
        let all = from_summary(&v, None);
        assert_eq!(all.state, "degraded");
        assert_eq!(all.incidents.len(), 1);
        let actions = from_summary(&v, Some("Actions"));
        assert_eq!(actions.state, "incident");
        let git = from_summary(&v, Some("Git Operations"));
        assert_eq!(git.state, "operational");
        assert!(git.incidents.is_empty());
    }

    #[test]
    fn detects_services_in_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join(".github/workflows")).unwrap();
        std::fs::write(root.join(".github/workflows/ci.yml"), "on: push").unwrap();
        std::fs::write(root.join("wrangler.toml"), "name = 'x'").unwrap();
        std::fs::write(root.join(".env.example"), "SENTRY_DSN=\nOTHER=1").unwrap();
        std::fs::write(root.join(".env"), "STRIPE_SECRET_KEY=sk_live_x").unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::write(root.join(".git/config"), "[remote \"origin\"]\n\turl = git@github.com:acme/web.git").unwrap();
        let pkgs = vec![Installed {
            ecosystem: "npm".into(),
            name: "@clerk/nextjs".into(),
            version: "5.0.0".into(),
            direct: true,
            dev: false,
            lockfile: "package-lock.json".into(),
        }];
        let locks = vec![Lockfile { path: "package-lock.json".into(), ecosystem: "npm".into(), package_count: 1, warning: None }];
        let ids: Vec<String> = detect(root, &pkgs, &locks).into_iter().map(|d| d.id).collect();
        for want in ["github-actions", "cloudflare", "sentry", "github", "clerk", "npm"] {
            assert!(ids.contains(&want.to_string()), "missing {want} in {ids:?}");
        }
        assert!(!ids.contains(&"stripe".to_string()), "read a real .env file");
    }
}
