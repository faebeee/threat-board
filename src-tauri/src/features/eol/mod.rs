//! Software past its end of life: runtimes, operating systems and frameworks that no longer get security
//! fixes, with their support dates from endoflife.date.
use crate::shared::findings::{AddRisk, Place};
use crate::shared::http::{Res, get_json};
use crate::shared::model::*;
use crate::shared::text;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};

/// Announce the end of support this long ahead.
const EOL_NOTICE_DAYS: i64 = 90;

/// Runtime versions a project pins in files such as `.nvmrc`, `.tool-versions`, `go.mod` and `package.json`.
pub fn read(name: &str, text: &str, rel: &str, out: &mut Vec<Runtime>) {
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
                let line = text.find("\"engines\"").map_or(1, |at| text::line_of(text, at));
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
/// endoflife.date products that are looked up, with the name shown for them.
const RUNTIMES: &[(&str, &str)] = &[
    ("nodejs", "Node.js"),
    ("python", "Python"),
    ("ruby", "Ruby"),
    ("php", "PHP"),
    ("go", "Go"),
    ("debian", "Debian"),
    ("ubuntu", "Ubuntu"),
    ("alpine-linux", "Alpine Linux"),
    ("postgresql", "PostgreSQL"),
    ("redis", "Redis"),
    ("nginx", "nginx"),
    ("mysql", "MySQL"),
    ("mariadb", "MariaDB"),
    ("mongodb", "MongoDB"),
    ("rabbitmq", "RabbitMQ"),
    ("elasticsearch", "Elasticsearch"),
    ("nextjs", "Next.js"),
    ("react", "React"),
    ("vue", "Vue"),
    ("nuxt", "Nuxt"),
    ("angular", "Angular"),
    ("electron", "Electron"),
    ("express", "Express"),
    ("svelte", "Svelte"),
    ("django", "Django"),
    ("laravel", "Laravel"),
    ("symfony", "Symfony"),
    ("rails", "Rails"),
];

/// Loads the support dates of every product we know, so the request says nothing about the code, and of the
/// `extra` products of the tracked software. Returns the cycles of every product and how many could not be loaded.
pub async fn cycles(c: &reqwest::Client, extra: &[&str]) -> (HashMap<String, Vec<Cycle>>, usize) {
    use futures::{StreamExt, stream};
    let mut ids: Vec<String> = RUNTIMES.iter().map(|r| r.0.to_string()).collect();
    for id in extra {
        if !ids.iter().any(|i| i == id) {
            ids.push(id.to_string());
        }
    }
    let results: Vec<(String, Res<Value>)> = stream::iter(ids)
        .map(|id| async move {
            let url = format!("https://endoflife.date/api/{id}.json");
            (id, get_json(c.get(url)).await)
        })
        .buffer_unordered(6)
        .collect()
        .await;
    let failed = results.iter().filter(|r| r.1.is_err()).count();
    let map = results.into_iter().filter_map(|(id, v)| Some((id, parse_cycles(&v.ok()?)))).collect();
    (map, failed)
}

/// Reads endoflife.date's list of release cycles.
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

/// The release cycle a version belongs to: by number, by Debian or Ubuntu code name, or an `lts/` alias.
pub fn cycle_of<'a>(cycles: &'a [Cycle], version: &str) -> Option<&'a Cycle> {
    let v = version.trim_start_matches("lts/").to_lowercase();
    cycles
        .iter()
        .filter(|c| v == c.cycle || v.starts_with(&format!("{}.", c.cycle)) || (!c.codename.is_empty() && v == c.codename))
        .max_by_key(|c| c.cycle.len())
}
/// (already over, when) if support ended or ends within 90 days.
pub fn support(c: &Cycle) -> Option<(bool, String)> {
    if c.eol == "past" {
        return Some((true, "some time ago".into()));
    }
    let end = chrono::NaiveDate::parse_from_str(&c.eol, "%Y-%m-%d").ok()?;
    let today = chrono::Local::now().date_naive();
    (end < today + chrono::Duration::days(EOL_NOTICE_DAYS)).then(|| (end < today, format!("on {}", end.format("%-d %B %Y"))))
}

/// The name shown for an endoflife.date product.
pub fn label(product: &str) -> &str {
    RUNTIMES.iter().find(|r| r.0 == product).map_or(product, |r| r.1)
}

/// One risk per release cycle of a runtime or framework that lost support or loses it within 90 days.
pub fn risks(s: &State, f: &Folder, add: &mut AddRisk) {
    let mut ended: BTreeMap<(String, String), (Vec<Place>, &Cycle)> = BTreeMap::new();
    let frameworks = f.scan.packages.iter().filter(|p| p.direct).filter_map(|p| {
        let product = FRAMEWORKS.iter().find(|x| x.0 == p.ecosystem && x.1 == p.name)?.2;
        Some(Runtime { product: product.into(), version: p.version.clone(), path: p.lockfile.clone(), line: 0 })
    });
    for r in f.scan.threats.runtimes.iter().cloned().chain(frameworks) {
        let Some(c) = s.cycles.get(&r.product).and_then(|c| cycle_of(c, &r.version)) else {
            continue;
        };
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
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn reads_pinned_runtime_versions() {
        let mut out = vec![];
        read(".nvmrc", "# comment\nv18.2\n", ".nvmrc", &mut out);
        read(".tool-versions", "nodejs 20.1.0\nterraform 1.5\npython 3.12\n", ".tool-versions", &mut out);
        read("package.json", "{\n  \"engines\": { \"node\": \"^16.x\" }\n}", "package.json", &mut out);
        read("package.json", "{\"engines\": {\"node\": \">=18\"}}", "b/package.json", &mut out);
        read("go.mod", "module x\ntoolchain go1.21.3\n", "go.mod", &mut out);
        let got: Vec<_> = out.iter().map(|r| (r.product.as_str(), r.version.as_str(), r.line)).collect();
        assert_eq!(got, [("nodejs", "18.2", 1), ("nodejs", "20.1.0", 1), ("python", "3.12", 3), ("nodejs", "16", 2), ("go", "1.21.3", 2)]);
    }

    #[test]
    fn reports_each_cycle_once_with_the_newest_supported_one() {
        let mut f = Folder { id: "f".into(), ..Default::default() };
        let rt = |path: &str| Runtime { product: "nodejs".into(), version: "12.1".into(), path: path.into(), line: 1 };
        f.scan.threats.runtimes = vec![rt(".nvmrc"), rt(".nvmrc"), rt("Dockerfile")];
        f.scan.packages.push(Installed {
            ecosystem: "npm".into(),
            name: "next".into(),
            version: "13.0.0".into(),
            direct: true,
            lockfile: "package-lock.json".into(),
            ..Default::default()
        });
        let mut s = State::default();
        s.cycles.insert(
            "nodejs".into(),
            vec![
                Cycle { cycle: "22".into(), eol: "2999-01-01".into(), ..Default::default() },
                Cycle { cycle: "12".into(), eol: "past".into(), ..Default::default() },
            ],
        );
        s.cycles.insert("nextjs".into(), vec![Cycle { cycle: "13".into(), eol: "2999-01-01".into(), ..Default::default() }]);
        let mut got = vec![];
        risks(&s, &f, &mut |_, id, severity, title, _, advice, places, _| got.push((id, severity, title, advice, places.len())));
        assert_eq!(
            got,
            [(
                "nodejs@12".to_string(),
                "moderate",
                "Node.js 12 no longer gets security fixes".to_string(),
                "Move to a supported version. The newest is 22.".to_string(),
                2
            )]
        );
    }
}
