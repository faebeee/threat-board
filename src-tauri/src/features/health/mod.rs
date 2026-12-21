//! Package health (README "Package health"): signs that a dependency is a risk before any advisory names it.
//!
//! - Lookalike names: a direct dependency whose name is one typo away from a widely used package. Worked out on this
//!   computer from a built-in list; nothing is sent.
//! - Deprecated versions, packages without a release for years and a low OpenSSF Scorecard score, from deps.dev. Only
//!   the names of direct dependencies and of vulnerable packages are sent, at most once a week each, and none from a
//!   private registry.
use crate::features::releases::Private;
use crate::shared::findings::Place;
use crate::shared::http::get_json;
use crate::shared::model::*;
use crate::shared::naming::py_name;
use chrono::DateTime;
use futures::{StreamExt, stream};
use reqwest::Client;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap};

const API: &str = "https://api.deps.dev/v3";
/// What deps.dev says changes slowly: ask again after a week.
const FRESH: i64 = 7 * 86_400;
const MAX_PER_RUN: usize = 250;
/// No release for this long counts as unmaintained.
pub const STALE_DAYS: i64 = 2 * 365;
/// An OpenSSF Scorecard score below this counts as weak.
pub const WEAK_SCORE: f32 = 3.0;
/// A lookalike first published this recently is more likely an attack than a coincidence.
const YOUNG_DAYS: i64 = 180;

/// deps.dev's name for an ecosystem it covers.
fn system(ecosystem: &str) -> Option<&'static str> {
    Some(match ecosystem {
        "npm" => "npm",
        "PyPI" => "pypi",
        "crates.io" => "cargo",
        "Go" => "go",
        "Maven" => "maven",
        "NuGet" => "nuget",
        "RubyGems" => "rubygems",
        _ => return None,
    })
}

/// The packages to ask about, with their installed versions: direct dependencies and vulnerable packages that were
/// never asked about, last asked more than a week ago, or since installed in another version.
pub fn wanted(s: &State, private: &Private, at: i64) -> Vec<(String, String, Vec<String>)> {
    let mut want: BTreeMap<(String, String), BTreeSet<String>> = BTreeMap::new();
    let machine = s.machine_folder();
    for p in s.folders.iter().chain(machine.as_ref()).flat_map(|f| &f.scan.packages) {
        let vulnerable = s.matches.get(&pkg_key(&p.ecosystem, &p.name, &p.version)).is_some_and(|m| !m.is_empty());
        if (p.direct || vulnerable) && system(&p.ecosystem).is_some() && !private.contains(&p.ecosystem, &p.name) && plain(&p.name) {
            want.entry((p.ecosystem.clone(), p.name.clone())).or_default().insert(p.version.clone());
        }
    }
    want.into_iter()
        .filter(|((eco, name), versions)| {
            s.health
                .get(&format!("{eco}|{name}"))
                .is_none_or(|h| at - h.checked > FRESH || versions.iter().any(|v| !h.versions.contains(v) || !h.previous.contains_key(v)))
        })
        .take(MAX_PER_RUN)
        .map(|((eco, name), versions)| (eco, name, versions.into_iter().collect()))
        .collect()
}

/// Names go into a URL, so leave out anything that could change its path.
fn plain(s: &str) -> bool {
    !s.contains("..") && s.chars().all(|c| c.is_alphanumeric() || "@/-_.:".contains(c))
}

fn encode(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

/// Asks deps.dev about each package; a package it could not answer for is left out, to be asked again next time.
pub async fn lookup(c: &Client, packages: Vec<(String, String, Vec<String>)>, at: i64) -> HashMap<String, Health> {
    stream::iter(packages)
        .map(|(eco, name, versions)| async move {
            let h = one(c, &eco, &name, versions, at).await?;
            Some((format!("{eco}|{name}"), h))
        })
        .buffer_unordered(8)
        .filter_map(|x| async { x })
        .collect()
        .await
}

async fn one(c: &Client, eco: &str, name: &str, versions: Vec<String>, at: i64) -> Option<Health> {
    let sys = system(eco)?;
    let pkg = get_json(c.get(format!("{API}/systems/{sys}/packages/{}", encode(name)))).await.ok()?;
    let mut h = from_package(&pkg, versions, at);
    if h.latest.is_empty() {
        return Some(h);
    }
    let url = format!("{API}/systems/{sys}/packages/{}/versions/{}", encode(name), encode(&h.latest));
    if let Ok(v) = get_json(c.get(url)).await {
        h.repo = source_repo(&v);
    }
    if !h.repo.is_empty()
        && let Ok(p) = get_json(c.get(format!("{API}/projects/{}", encode(&h.repo)))).await
    {
        (h.score, h.weak_checks) = scorecard(&p);
    }
    Some(h)
}

/// Releases, the latest version and deprecations from deps.dev's package answer.
pub fn from_package(pkg: &Value, versions: Vec<String>, at: i64) -> Health {
    let list = pkg["versions"].as_array().cloned().unwrap_or_default();
    let version = |v: &Value| v["versionKey"]["version"].as_str().unwrap_or_default().to_string();
    let published: Vec<i64> = list.iter().filter_map(|v| DateTime::parse_from_rfc3339(v["publishedAt"].as_str()?).ok()).map(|d| d.timestamp()).collect();
    let latest = list.iter().find(|v| v["isDefault"].as_bool() == Some(true));
    let deprecated = list.iter().filter(|v| v["isDeprecated"].as_bool() == Some(true)).map(version).filter(|v| versions.contains(v)).collect();
    let dated: Vec<(String, i64)> =
        list.iter().filter_map(|v| Some((version(v), DateTime::parse_from_rfc3339(v["publishedAt"].as_str()?).ok()?.timestamp()))).collect();
    let previous = versions.iter().map(|v| (v.clone(), previous(&dated, v))).collect();
    Health {
        checked: at,
        deprecated,
        versions,
        latest: latest.map(version).unwrap_or_default(),
        package_deprecated: latest.is_some_and(|v| v["isDeprecated"].as_bool() == Some(true)),
        first_release: published.iter().copied().min().unwrap_or(0),
        last_release: published.iter().copied().max().unwrap_or(0),
        previous,
        ..Default::default()
    }
}

/// The version published last before `installed`, leaving out pre-releases unless `installed` is one. Empty when
/// there is none, or `installed` has no known date.
fn previous(dated: &[(String, i64)], installed: &str) -> String {
    let Some(at) = dated.iter().find(|(v, _)| v == installed).map(|(_, t)| *t) else {
        return String::new();
    };
    let pre = installed.contains('-');
    dated.iter().filter(|(v, t)| *t < at && v != installed && (pre || !v.contains('-'))).max_by_key(|(_, t)| *t).map(|(v, _)| v.clone()).unwrap_or_default()
}

/// The repository a version says its source is in.
pub fn source_repo(version: &Value) -> String {
    version["relatedProjects"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|p| p["relationType"].as_str() == Some("SOURCE_REPO"))
        .and_then(|p| p["projectKey"]["id"].as_str())
        .unwrap_or_default()
        .to_string()
}

/// The overall Scorecard score of a project and its checks that scored 0.
pub fn scorecard(project: &Value) -> (Option<f32>, Vec<String>) {
    let card = &project["scorecard"];
    let score = card["overallScore"].as_f64().map(|s| s as f32);
    let weak = card["checks"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|c| c["score"].as_i64() == Some(0))
        .filter_map(|c| c["name"].as_str().map(str::to_string))
        .collect();
    (score, weak)
}

/// Where to read about a package: its source repository's releases, or its registry page.
pub fn notes_url(s: &State, ecosystem: &str, name: &str) -> String {
    match s.health.get(&format!("{ecosystem}|{name}")) {
        Some(h) if h.repo.starts_with("github.com/") => format!("https://{}/releases", h.repo),
        _ => crate::shared::naming::registry_url(ecosystem, name, ""),
    }
}

// ---------------------------------------------------------------- risks

type Add<'a> = dyn FnMut(&'static str, String, &'static str, String, String, String, Vec<Place>, String) + 'a;

/// The health risks of one project's direct dependencies.
pub fn risks(s: &State, f: &Folder, add: &mut Add) {
    let today = now();
    let mut seen = BTreeSet::new();
    for p in f.scan.packages.iter().filter(|p| p.direct) {
        if !seen.insert((p.ecosystem.as_str(), p.name.as_str(), p.version.as_str())) {
            continue;
        }
        let place = || vec![Place { path: p.lockfile.clone(), line: 0 }];
        let h = s.health.get(&format!("{}|{}", p.ecosystem, p.name));
        let page = crate::shared::naming::registry_url(&p.ecosystem, &p.name, &p.version);

        if let Some(popular) = lookalike(&p.ecosystem, &p.name)
            && seen.insert((p.ecosystem.as_str(), p.name.as_str(), ""))
        {
            let age = h.filter(|h| h.first_release > 0).map(|h| (today - h.first_release) / 86_400);
            let young = age.is_some_and(|d| d < YOUNG_DAYS);
            let since = age.map_or(String::new(), |d| format!(", and it was first published {}", days(d)));
            add(
                "lookalike",
                format!("{}|{}", p.ecosystem, p.name),
                if young { "high" } else { "moderate" },
                format!("{} looks like {popular}", p.name),
                format!(
                    "Its name is one typo away from {popular}, a widely used package{since}. Attackers publish packages under such names so they get installed by mistake."
                ),
                format!(
                    "Check that {} is the package you meant. If you meant {popular}, remove it, and replace any secrets the projects and CI that installed it could read.",
                    p.name
                ),
                place(),
                page.clone(),
            );
        }

        let Some(h) = h else { continue };
        if h.deprecated.contains(&p.version) {
            let (detail, advice) = if h.package_deprecated {
                (
                    "Its maintainers deprecated the whole package, so it will not get security fixes.".to_string(),
                    "Look for a maintained replacement.".to_string(),
                )
            } else {
                (format!("Its maintainers deprecated this version. {} is the current release.", h.latest), format!("Update to {}.", h.latest))
            };
            add(
                "deprecated",
                format!("{}|{}@{}", p.ecosystem, p.name, p.version),
                "moderate",
                format!("{} {} is deprecated", p.name, p.version),
                detail,
                advice,
                place(),
                page.clone(),
            );
        }

        let idle = (h.last_release > 0).then(|| (today - h.last_release) / 86_400).filter(|d| *d > STALE_DAYS);
        let weak = h.score.filter(|s| *s < WEAK_SCORE);
        if (idle.is_some() || weak.is_some()) && seen.insert((p.ecosystem.as_str(), p.name.as_str(), "unmaintained")) {
            let title = match (idle, weak) {
                (Some(d), _) => format!("{} has had no release for {}", p.name, years(d)),
                (None, Some(score)) => {
                    format!("{} scores {score:.1} of 10 on OpenSSF Scorecard", p.name)
                }
                (None, None) => continue,
            };
            let mut detail = vec![];
            if let Some(d) = idle {
                detail.push(format!("The newest release is {} old, so a vulnerability found now may never be fixed.", years(d)));
            }
            if let Some(score) = weak {
                let checks = if h.weak_checks.is_empty() { String::new() } else { format!(" Checks that scored 0: {}.", h.weak_checks.join(", ")) };
                detail.push(format!("Its repository scores {score:.1} of 10 on OpenSSF Scorecard, which rates security practices such as code review, branch protection and maintenance.{checks}"));
            }
            let url = if h.repo.is_empty() { page.clone() } else { format!("https://scorecard.dev/viewer/?uri={}", h.repo) };
            add(
                "unmaintained",
                format!("{}|{}", p.ecosystem, p.name),
                "low",
                title,
                detail.join(" "),
                "Nothing to do right away. When you next touch this code, consider a maintained alternative.".into(),
                place(),
                url,
            );
        }
    }
}

fn days(d: i64) -> String {
    match d {
        0 => "today".into(),
        1 => "yesterday".into(),
        n => format!("{n} days ago"),
    }
}

fn years(days: i64) -> String {
    match days / 365 {
        0 | 1 => "over a year".into(),
        n => format!("over {n} years"),
    }
}

// ---------------------------------------------------------------- lookalike names

/// Widely used packages whose names are worth copying. A package on this list is never a lookalike itself.
const POPULAR: &[(&str, &[&str])] = &[
    (
        "npm",
        &[
            "react",
            "react-dom",
            "react-router",
            "react-router-dom",
            "redux",
            "react-redux",
            "next",
            "vue",
            "vue-router",
            "vuex",
            "nuxt",
            "svelte",
            "angular",
            "rxjs",
            "zone.js",
            "lodash",
            "lodash.merge",
            "underscore",
            "ramda",
            "moment",
            "dayjs",
            "date-fns",
            "luxon",
            "axios",
            "node-fetch",
            "cross-fetch",
            "got",
            "request",
            "superagent",
            "express",
            "koa",
            "fastify",
            "hapi",
            "body-parser",
            "cookie-parser",
            "cors",
            "helmet",
            "morgan",
            "multer",
            "passport",
            "jsonwebtoken",
            "bcrypt",
            "bcryptjs",
            "crypto-js",
            "uuid",
            "nanoid",
            "chalk",
            "colors",
            "commander",
            "yargs",
            "minimist",
            "inquirer",
            "ora",
            "debug",
            "dotenv",
            "cross-env",
            "nodemon",
            "concurrently",
            "rimraf",
            "mkdirp",
            "glob",
            "globby",
            "minimatch",
            "micromatch",
            "fast-glob",
            "chokidar",
            "fs-extra",
            "graceful-fs",
            "semver",
            "qs",
            "classnames",
            "clsx",
            "prop-types",
            "styled-components",
            "emotion",
            "tailwindcss",
            "postcss",
            "autoprefixer",
            "sass",
            "less",
            "webpack",
            "webpack-cli",
            "webpack-dev-server",
            "babel-loader",
            "css-loader",
            "style-loader",
            "vite",
            "rollup",
            "esbuild",
            "parcel",
            "typescript",
            "ts-node",
            "tslib",
            "eslint",
            "prettier",
            "jest",
            "mocha",
            "chai",
            "sinon",
            "vitest",
            "cypress",
            "puppeteer",
            "playwright",
            "mongoose",
            "mongodb",
            "mysql",
            "mysql2",
            "sequelize",
            "typeorm",
            "prisma",
            "knex",
            "redis",
            "ioredis",
            "socket.io",
            "socket.io-client",
            "graphql",
            "apollo-server",
            "jquery",
            "bootstrap",
            "three",
            "d3",
            "chart.js",
            "echarts",
            "immer",
            "zustand",
            "mobx",
            "formik",
            "yup",
            "zod",
            "joi",
            "ajv",
            "validator",
            "handlebars",
            "ejs",
            "pug",
            "marked",
            "markdown-it",
            "highlight.js",
            "sharp",
            "jimp",
            "canvas",
            "electron",
            "electron-builder",
            "core-js",
            "regenerator-runtime",
            "whatwg-fetch",
            "event-stream",
            "eventemitter3",
            "async",
            "bluebird",
            "p-limit",
            "pino",
            "winston",
            "bunyan",
            "aws-sdk",
            "firebase",
            "stripe",
            "twilio",
            "openai",
            "nodemailer",
            "xml2js",
            "cheerio",
            "jsdom",
            "ws",
            "http-proxy",
            "http-proxy-middleware",
            "compression",
            "serve-static",
            "connect",
            "lru-cache",
            "node-cache",
            "web3",
            "ethers",
            "bignumber.js",
            "big.js",
            "decimal.js",
            "numeral",
            "shelljs",
            "execa",
            "cross-spawn",
            "which",
            "tar",
            "archiver",
            "unzipper",
            "form-data",
            "mime",
            "mime-types",
            "path-to-regexp",
            "cookie",
            "js-yaml",
            "yaml",
            "ini",
            "json5",
            "papaparse",
            "csv-parse",
            "xlsx",
            "pdfkit",
            "puppeteer-core",
            "discord.js",
            "telegraf",
            "node-sass",
            "react-native",
            "expo",
            "gatsby",
            "remix",
            "astro",
            "storybook",
            "lerna",
            "nx",
            "turbo",
            "husky",
            "lint-staged",
        ],
    ),
    (
        "PyPI",
        &[
            "requests",
            "urllib3",
            "certifi",
            "idna",
            "charset-normalizer",
            "setuptools",
            "wheel",
            "pip",
            "six",
            "python-dateutil",
            "pytz",
            "numpy",
            "pandas",
            "scipy",
            "matplotlib",
            "seaborn",
            "scikit-learn",
            "tensorflow",
            "keras",
            "torch",
            "torchvision",
            "transformers",
            "huggingface-hub",
            "tokenizers",
            "openai",
            "anthropic",
            "langchain",
            "pydantic",
            "fastapi",
            "starlette",
            "uvicorn",
            "gunicorn",
            "flask",
            "django",
            "djangorestframework",
            "celery",
            "redis",
            "boto3",
            "botocore",
            "s3transfer",
            "awscli",
            "google-cloud-storage",
            "google-api-core",
            "protobuf",
            "grpcio",
            "sqlalchemy",
            "alembic",
            "psycopg2",
            "psycopg2-binary",
            "pymysql",
            "pymongo",
            "jinja2",
            "markupsafe",
            "werkzeug",
            "itsdangerous",
            "click",
            "colorama",
            "rich",
            "typer",
            "tqdm",
            "pyyaml",
            "toml",
            "tomli",
            "attrs",
            "cryptography",
            "pyopenssl",
            "paramiko",
            "bcrypt",
            "pyjwt",
            "oauthlib",
            "requests-oauthlib",
            "httpx",
            "aiohttp",
            "beautifulsoup4",
            "lxml",
            "selenium",
            "scrapy",
            "pillow",
            "opencv-python",
            "pytest",
            "pytest-cov",
            "coverage",
            "mock",
            "tox",
            "black",
            "flake8",
            "pylint",
            "mypy",
            "isort",
            "ruff",
            "jupyter",
            "ipython",
            "notebook",
            "jupyterlab",
            "pyarrow",
            "polars",
            "dask",
            "numba",
            "sympy",
            "networkx",
            "statsmodels",
            "xgboost",
            "lightgbm",
            "nltk",
            "spacy",
            "gensim",
            "docker",
            "kubernetes",
            "ansible",
            "fabric",
            "python-dotenv",
            "jsonschema",
            "marshmallow",
            "simplejson",
            "ujson",
            "orjson",
            "msgpack",
            "packaging",
            "filelock",
            "platformdirs",
            "virtualenv",
            "poetry",
            "pipenv",
            "twine",
            "build",
            "wrapt",
            "decorator",
            "cffi",
            "pycparser",
            "pyparsing",
            "psutil",
            "pywin32",
            "colorlog",
            "loguru",
            "structlog",
            "sentry-sdk",
            "stripe",
            "twilio",
            "slack-sdk",
            "discord.py",
            "tweepy",
            "pygame",
            "kivy",
            "streamlit",
            "gradio",
            "dash",
            "plotly",
            "bokeh",
            "openpyxl",
            "xlrd",
            "python-docx",
            "reportlab",
            "pypdf2",
        ],
    ),
    (
        "crates.io",
        &[
            "serde",
            "serde_json",
            "serde_derive",
            "serde_yaml",
            "toml",
            "tokio",
            "futures",
            "async-trait",
            "reqwest",
            "hyper",
            "axum",
            "actix-web",
            "warp",
            "rocket",
            "tower",
            "tonic",
            "prost",
            "rand",
            "regex",
            "lazy_static",
            "once_cell",
            "anyhow",
            "thiserror",
            "log",
            "env_logger",
            "tracing",
            "tracing-subscriber",
            "clap",
            "structopt",
            "chrono",
            "time",
            "uuid",
            "url",
            "base64",
            "hex",
            "sha2",
            "md5",
            "ring",
            "rustls",
            "openssl",
            "native-tls",
            "bytes",
            "itertools",
            "rayon",
            "crossbeam",
            "parking_lot",
            "dashmap",
            "indexmap",
            "hashbrown",
            "smallvec",
            "bitflags",
            "libc",
            "winapi",
            "nix",
            "cc",
            "syn",
            "quote",
            "proc-macro2",
            "diesel",
            "sqlx",
            "rusqlite",
            "redis",
            "mongodb",
            "tempfile",
            "walkdir",
            "glob",
            "ignore",
            "notify",
            "dirs",
            "directories",
            "image",
            "num",
            "num-traits",
            "byteorder",
            "flate2",
            "zip",
            "tar",
            "csv",
            "nom",
            "pest",
            "tauri",
            "wasm-bindgen",
            "web-sys",
            "js-sys",
            "getrandom",
        ],
    ),
];

/// The widely used package a direct dependency's name imitates: one letter added, dropped, changed or swapped, or the
/// same letters with other separators. Scoped npm names are left alone, as a scope belongs to one owner.
pub fn lookalike(ecosystem: &str, name: &str) -> Option<&'static str> {
    let popular = POPULAR.iter().find(|(e, _)| *e == ecosystem)?.1;
    let norm = |n: &str| {
        if ecosystem == "PyPI" { py_name(n) } else { n.to_lowercase() }
    };
    let own = norm(name);
    if name.starts_with('@') || popular.iter().any(|p| norm(p) == own) {
        return None;
    }
    let squash = |n: &str| n.chars().filter(|c| !"-_.".contains(*c)).collect::<String>();
    popular.iter().copied().find(|p| {
        let p = norm(p);
        (squash(&p) == squash(&own) && squash(&p).len() >= 4) || (p.len() >= 5 && own.len() >= 5 && one_typo(&p, &own))
    })
}

/// Whether two names differ by exactly one added, dropped, changed or swapped letter.
fn one_typo(a: &str, b: &str) -> bool {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    if a == b || a.len().abs_diff(b.len()) > 1 {
        return false;
    }
    let start = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let (x, y) = (&a[start..], &b[start..]);
    match x.len().cmp(&y.len()) {
        std::cmp::Ordering::Equal => x[1..] == y[1..] || (x.len() >= 2 && x[0] == y[1] && x[1] == y[0] && x[2..] == y[2..]),
        std::cmp::Ordering::Less => x == &y[1..],
        std::cmp::Ordering::Greater => &x[1..] == y,
    }
}

/// Packages deps.dev should be asked about now. Forgets answers about packages no longer installed, and asks
/// nothing when package health is off.
pub fn due(s: &mut State, at: i64) -> Vec<(String, String, Vec<String>)> {
    let machine = s.machine_folder();
    let installed: std::collections::HashSet<String> =
        s.folders.iter().chain(machine.as_ref()).flat_map(|f| &f.scan.packages).map(|p| format!("{}|{}", p.ecosystem, p.name)).collect();
    s.health.retain(|k, _| installed.contains(k));
    if !s.settings.package_health {
        return vec![];
    }
    let private = Private::read(s.folders.iter().map(|f| std::path::Path::new(&f.path)));
    wanted(s, &private, at)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn finds_names_one_typo_from_a_popular_package() {
        assert_eq!(lookalike("npm", "lodahs"), Some("lodash"));
        assert_eq!(lookalike("npm", "expresss"), Some("express"));
        assert_eq!(lookalike("npm", "axois"), Some("axios"));
        assert_eq!(lookalike("npm", "reactdom"), Some("react-dom"));
        assert_eq!(lookalike("PyPI", "reqeusts"), Some("requests"));
        assert_eq!(lookalike("PyPI", "python_dateutil"), None, "the same name, as PyPI reads it");
        assert_eq!(lookalike("crates.io", "serde-json"), Some("serde_json"));
    }

    #[test]
    fn leaves_popular_short_and_scoped_names_alone() {
        assert_eq!(lookalike("npm", "lodash"), None);
        assert_eq!(lookalike("npm", "colors"), None, "on the list itself, though one letter from color");
        assert_eq!(lookalike("npm", "ws2"), None, "too short to tell");
        assert_eq!(lookalike("npm", "@acme/lodahs"), None);
        assert_eq!(lookalike("npm", "left-pad"), None);
        assert_eq!(lookalike("Go", "lodahs"), None);
    }

    #[test]
    fn reads_releases_deprecations_and_the_latest_version() {
        let pkg = json!({"versions": [
            {"versionKey": {"version": "1.0.0"}, "publishedAt": "2019-01-01T00:00:00Z", "isDeprecated": true},
            {"versionKey": {"version": "2.0.0"}, "publishedAt": "2021-06-01T00:00:00Z", "isDefault": true},
        ]});
        let h = from_package(&pkg, vec!["1.0.0".into()], 99);
        assert_eq!((h.latest.as_str(), h.deprecated.clone(), h.package_deprecated, h.checked), ("2.0.0", vec!["1.0.0".to_string()], false, 99));
        assert_eq!(h.first_release, 1_546_300_800);
        assert_eq!(h.last_release, 1_622_505_600);
    }

    #[test]
    fn finds_the_version_published_before_each_installed_one() {
        let pkg = json!({"versions": [
            {"versionKey": {"version": "1.0.0"}, "publishedAt": "2020-01-01T00:00:00Z"},
            {"versionKey": {"version": "1.1.0-beta.1"}, "publishedAt": "2020-02-01T00:00:00Z"},
            {"versionKey": {"version": "1.1.0"}, "publishedAt": "2020-03-01T00:00:00Z"},
            {"versionKey": {"version": "1.2.0-rc.1"}, "publishedAt": "2020-04-01T00:00:00Z"},
        ]});
        let h = from_package(&pkg, vec!["1.0.0".into(), "1.1.0".into(), "1.2.0-rc.1".into(), "9.9.9".into()], 1);
        let got: Vec<(&str, &str)> = h.previous.iter().map(|(a, b)| (a.as_str(), b.as_str())).collect();
        assert_eq!(got, [("1.0.0", ""), ("1.1.0", "1.0.0"), ("1.2.0-rc.1", "1.1.0"), ("9.9.9", "")]);
    }

    #[test]
    fn reads_the_source_repository_and_its_scorecard() {
        let v = json!({"relatedProjects": [{"projectKey": {"id": "github.com/a/docs"}, "relationType": "ISSUE_TRACKER"}, {"projectKey": {"id": "github.com/a/b"}, "relationType": "SOURCE_REPO"}]});
        assert_eq!(source_repo(&v), "github.com/a/b");
        let p = json!({"scorecard": {"overallScore": 2.4, "checks": [{"name": "Maintained", "score": 0}, {"name": "Code-Review", "score": 3}]}});
        assert_eq!(scorecard(&p), (Some(2.4), vec!["Maintained".to_string()]));
        assert_eq!(scorecard(&json!({})), (None, vec![]));
    }

    fn state(packages: Vec<Installed>) -> State {
        let mut s = State::default();
        s.folders.push(Folder { id: "f".into(), ..Default::default() });
        s.folders[0].scan.packages = packages;
        s
    }

    fn installed(name: &str, version: &str, direct: bool) -> Installed {
        Installed { ecosystem: "npm".into(), name: name.into(), version: version.into(), direct, dev: false, lockfile: "package-lock.json".into(), via: vec![] }
    }

    #[test]
    fn asks_about_direct_and_vulnerable_packages_once_a_week() {
        let mut s = state(vec![installed("a", "1.0.0", true), installed("b", "1.0.0", false), installed("c", "2.0.0", false)]);
        s.matches.insert(pkg_key("npm", "c", "2.0.0"), vec!["GHSA-1".into()]);
        let names = |s: &State, at| wanted(s, &Private::default(), at).into_iter().map(|(_, n, _)| n).collect::<Vec<_>>();
        assert_eq!(names(&s, 1000), ["a", "c"]);
        s.health.insert("npm|a".into(), Health { checked: 1000, versions: vec!["1.0.0".into()], ..Default::default() });
        assert_eq!(names(&s, 2000), ["a", "c"], "saved before the previous versions were kept");
        s.health.get_mut("npm|a").unwrap().previous.insert("1.0.0".into(), String::new());
        assert_eq!(names(&s, 2000), ["c"]);
        assert_eq!(names(&s, 1000 + FRESH + 1), ["a", "c"]);
        s.folders[0].scan.packages[0].version = "1.1.0".into();
        assert_eq!(names(&s, 2000), ["a", "c"], "another version is installed now");
    }

    #[test]
    fn raises_lookalike_deprecated_and_unmaintained_risks() {
        let mut s = state(vec![installed("lodahs", "1.0.0", true), installed("old", "1.0.0", true), installed("fine", "1.0.0", true)]);
        let at = now();
        s.health.insert("npm|lodahs".into(), Health { first_release: at - 3 * 86_400, ..Default::default() });
        s.health.insert(
            "npm|old".into(),
            Health {
                deprecated: vec!["1.0.0".into()],
                latest: "2.0.0".into(),
                last_release: at - 3 * 365 * 86_400,
                score: Some(2.0),
                weak_checks: vec!["Maintained".into()],
                repo: "github.com/x/old".into(),
                ..Default::default()
            },
        );
        s.health.insert("npm|fine".into(), Health { last_release: at, score: Some(8.0), ..Default::default() });
        let mut out = vec![];
        risks(&s, &s.folders[0].clone(), &mut |kind, _id, severity, title, detail, advice, _places, url| {
            out.push((kind, severity, title, detail, advice, url))
        });
        let summary: Vec<(&str, &str, &str)> = out.iter().map(|r| (r.0, r.1, r.2.as_str())).collect();
        assert_eq!(
            summary,
            [
                ("lookalike", "high", "lodahs looks like lodash"),
                ("deprecated", "moderate", "old 1.0.0 is deprecated"),
                ("unmaintained", "low", "old has had no release for over 3 years"),
            ]
        );
        assert!(out[0].3.contains("first published 3 days ago"));
        assert_eq!(out[1].4, "Update to 2.0.0.");
        assert!(out[2].3.contains("scores 2.0 of 10") && out[2].3.contains("Maintained"));
        assert_eq!(out[2].5, "https://scorecard.dev/viewer/?uri=github.com/x/old");
    }

    #[test]
    fn forgets_removed_packages_and_respects_the_setting() {
        let mut s = State::default();
        s.health.insert("npm|gone".into(), Health::default());
        let p = Installed { ecosystem: "npm".into(), name: "lodash".into(), version: "4.0.0".into(), direct: true, ..Default::default() };
        s.folders.push(Folder { id: "/nowhere".into(), path: "/nowhere".into(), scan: Scan { packages: vec![p], ..Default::default() }, ..Default::default() });
        assert_eq!(due(&mut s, 1000).len(), 1);
        assert!(s.health.is_empty());
        s.settings.package_health = false;
        assert!(due(&mut s, 1000).is_empty());
    }
}
