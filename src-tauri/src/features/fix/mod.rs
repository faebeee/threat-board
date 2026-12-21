//! Applies a fix on a new git branch.
//!
//! The work happens in a temporary worktree, so the user's own checkout and uncommitted changes are
//! never touched. Nothing is pushed, and install scripts of packages are not run.
use crate::features::packages::{PackageRow, Tier};
use crate::features::projects;
use crate::features::risks;
use crate::shared::findings::Risk;
use crate::shared::model::*;
use crate::shared::naming::{ACTIONS, py_name};
use crate::shared::{tools, version};
use ignore::WalkBuilder;
use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::Duration;
use tokio::sync::watch;

const STEP_LIMIT: Duration = Duration::from_secs(10 * 60);
const TEST_LIMIT: Duration = Duration::from_secs(20 * 60);

#[derive(Debug, Clone, PartialEq)]
enum Step {
    /// `quiet` arguments only matter for running it here and are not shown.
    Run { dir: String, args: Vec<String>, quiet: Vec<String> },
    /// Changes `name==from` in a requirements file.
    Requirement { file: String, name: String, from: String, to: String },
    /// Points an action at the commit behind a tag or branch.
    Action { file: String, name: String, from: String, to: String },
}

impl Step {
    fn show(&self) -> String {
        match self {
            Step::Run { dir, args, .. } if dir.is_empty() => join(args),
            Step::Run { dir, args, .. } => format!("cd {} && {}", quote(dir), join(args)),
            Step::Requirement { file, name, from, to } => format!("In {file}, change {name}=={from} to {name}=={to}"),
            Step::Action { file, name, to, .. } => {
                format!("In {file}, pin {name} to the commit of {to}")
            }
        }
    }
}

/// What has to be true after the steps.
#[derive(Debug, Clone)]
struct Check {
    lockfile: String,
    ecosystem: String,
    name: String,
}

/// How a finding is fixed: the steps, the checks that prove it worked, and the tests to run. Built by the app, never
/// from what the window sends.
#[derive(Debug, Clone, Default)]
pub struct Plan {
    title: String,
    root: PathBuf,
    folder_id: String,
    steps: Vec<Step>,
    /// Tried when the package is still there in an affected version after `steps`.
    retry: Vec<Step>,
    checks: Vec<Check>,
    vulns: Vec<Vuln>,
    prepare: Option<Step>,
    tests: Option<Step>,
    files: Vec<String>,
    blocked: Option<String>,
}

/// What the window shows of a plan before it runs.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanView {
    title: String,
    /// Ready to paste into a terminal, if every step is a command.
    command: Option<String>,
    steps: Vec<String>,
    tests: Option<String>,
    /// Why the app can't do this by itself.
    blocked: Option<String>,
}

impl Plan {
    /// The id of the folder the plan changes.
    pub fn folder_id(&self) -> &str {
        &self.folder_id
    }

    /// The steps as a person would type them, and the command that runs the project's tests. Empty when the app
    /// knows no steps, such as for a package without a fixed version.
    pub fn shown(&self) -> (Vec<String>, Option<String>) {
        (self.steps.iter().map(Step::show).collect(), self.tests.as_ref().map(Step::show))
    }

    /// Keeps the app from applying it, with the reason; the command is still shown.
    pub fn block(&mut self, why: String) {
        self.blocked = Some(why);
    }
}

fn join(args: &[String]) -> String {
    args.iter().map(|a| quote(a)).collect::<Vec<_>>().join(" ")
}

fn quote(s: &str) -> String {
    if !s.is_empty() && s.chars().all(|c| c.is_alphanumeric() || "@/-_.+:=,^~".contains(c)) { s.into() } else { format!("'{}'", s.replace('\'', r"'\''")) }
}

/// Names and versions come from lockfiles and advisories, so make sure they can't act as options.
fn is_safe(s: &str) -> bool {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[@A-Za-z0-9][\w@./+~-]*$").unwrap());
    RE.is_match(s) && !s.contains("..")
}

fn run(dir: &str, args: &[&str], quiet: &[&str]) -> Step {
    let own = |a: &[&str]| a.iter().map(|s| s.to_string()).collect();
    Step::Run { dir: dir.into(), args: own(args), quiet: own(quiet) }
}

/// The plan that moves a vulnerable package to its fixed version, with the package manager the project uses.
pub fn for_package(s: &State, row: &PackageRow) -> Plan {
    let folder = s.folders.iter().find(|f| f.id == row.folder_id);
    let mut plan = Plan { root: PathBuf::from(folder.map_or("", |f| &f.path)), folder_id: row.folder_id.clone(), ..Default::default() };
    if row.folder_id == MACHINE {
        let how = match row.installs.first().map(|i| i.lockfile.as_str()).unwrap_or_default() {
            l if l.ends_with(".json") => "Change the version in the MCP configuration shown".to_string(),
            _ if row.ecosystem == "npm" => format!("Run npm install -g {}@{}", row.name, row.fix.as_deref().unwrap_or("latest")),
            "~/.cargo/bin" => format!("Run cargo install {}", row.name),
            l if l.contains("/uv/") => format!("Run uv tool upgrade {}", row.name),
            _ if row.ecosystem == "PyPI" => format!("Run pipx upgrade {}", row.name),
            _ => "Update it with the tool that installed it".into(),
        };
        plan.title = row.name.clone();
        plan.blocked = Some(format!("This is installed on your computer, not in a project. {how}"));
        return plan;
    }
    let Some(fix) = row.fix.clone().filter(|_| !row.malware || row.ecosystem == ACTIONS) else {
        plan.title = row.name.clone();
        plan.blocked = Some(if row.malware { "Remove this package by hand" } else { "No fixed version has been published yet" }.into());
        return plan;
    };
    plan.title = format!("Update {} to {fix}", row.name);
    if !is_safe(&row.name) || !is_safe(&fix) {
        plan.blocked = Some("This package has an unusual name or version, so update it by hand".into());
        return plan;
    }
    let open = |a: &&crate::features::packages::Finding| a.tier != Tier::Dismissed && a.fix.is_some();
    plan.vulns = row.advisories.iter().filter(open).filter_map(|a| s.vulns.get(&a.id)).cloned().collect();

    let mut locks: Vec<&str> = row.installs.iter().map(|i| i.lockfile.as_str()).collect();
    locks.dedup();
    for lock in locks {
        let versions: Vec<&str> = row.installs.iter().filter(|i| i.lockfile == lock).map(|i| i.version.as_str()).collect();
        let before = plan.steps.len();
        add_steps(&mut plan, &row.ecosystem, &row.name, lock, &versions, &fix, row.direct, row.dev);
        if plan.steps.len() == before {
            plan.blocked = Some(format!("{lock} has no update command this app knows, so change it by hand"));
        }
        plan.files.push(lock.into());
        if row.ecosystem != ACTIONS {
            plan.checks.push(Check { lockfile: lock.into(), ecosystem: row.ecosystem.clone(), name: row.name.clone() });
        }
    }
    plan
}

/// Pins an action that follows a tag or branch.
pub fn for_action(s: &State, risk: &Risk) -> Option<Plan> {
    let folder = s.folders.iter().find(|f| f.id == risk.folder_id)?;
    let (name, reference) = risk.id.strip_prefix("action:")?.split_once('@')?;
    let mut plan = Plan { title: format!("Pin {name} to a commit"), root: PathBuf::from(&folder.path), folder_id: folder.id.clone(), ..Default::default() };
    for p in &risk.places {
        if !plan.files.contains(&p.path) {
            plan.files.push(p.path.clone());
            plan.steps.push(Step::Action { file: p.path.clone(), name: name.into(), from: reference.into(), to: reference.into() });
        }
    }
    Some(plan)
}

#[allow(clippy::too_many_arguments)]
fn add_steps(plan: &mut Plan, eco: &str, name: &str, lock: &str, versions: &[&str], fix: &str, direct: bool, dev: bool) {
    let (dir, file) = lock.rsplit_once('/').unwrap_or(("", lock));
    let at = plan.root.join(dir);
    let exact = format!("{name}@{fix}");
    let steps = &mut plan.steps;
    match (eco, file) {
        (ACTIONS, _) => {
            for v in versions {
                steps.push(Step::Action { file: lock.into(), name: name.into(), from: v.to_string(), to: fix.into() });
            }
        }
        ("npm", _) => {
            let uses = declaring(&at, name);
            let pinned = uses.iter().any(|u| u.1);
            match file {
                "pnpm-lock.yaml" => {
                    let quiet = ["--lockfile-only", "--ignore-scripts"];
                    let deep = run(dir, &["pnpm", "update", "-r", "--depth", "Infinity", name], &quiet);
                    if uses.is_empty() {
                        steps.push(deep);
                    } else {
                        steps.push(run(dir, &["pnpm", "update", "-r", &exact], &quiet));
                        plan.retry.push(deep);
                    }
                }
                "yarn.lock" if std::fs::read_to_string(at.join(file)).is_ok_and(|t| t.contains("__metadata:")) => {
                    let args = if uses.is_empty() { vec!["yarn", "up", "-R", name] } else { vec!["yarn", "up", &exact] };
                    steps.push(run(dir, &args, &["--mode=update-lockfile"]));
                }
                "yarn.lock" => {
                    for (sub, _) in &uses {
                        steps.push(run(&path(dir, sub), &["yarn", "upgrade", &exact], &["--ignore-scripts"]));
                    }
                }
                "bun.lock" => {
                    for (sub, _) in &uses {
                        steps.push(run(&path(dir, sub), &["bun", "update", &exact], &["--ignore-scripts"]));
                    }
                }
                _ => {
                    let quiet = ["--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"];
                    let update = run(dir, &["npm", "update", name], &quiet);
                    if uses.is_empty() {
                        steps.push(update);
                    } else {
                        let mut args = vec!["npm", "install", &exact];
                        for (sub, _) in uses.iter().filter(|u| !u.0.is_empty()) {
                            args.extend(["-w", sub]);
                        }
                        if uses.iter().any(|u| u.0.is_empty()) && uses.len() > 1 {
                            args.push("--include-workspace-root");
                        }
                        if pinned {
                            args.push("--save-exact");
                        }
                        steps.push(run(dir, &args, &quiet));
                        plan.retry.push(update);
                    }
                }
            }
            if let Some(test) = js_test(&at) {
                let tool = match file {
                    "pnpm-lock.yaml" => "pnpm",
                    "yarn.lock" => "yarn",
                    "bun.lock" => "bun",
                    _ => "npm",
                };
                plan.prepare = Some(match tool {
                    "npm" => run(dir, &["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"], &[]),
                    "pnpm" | "bun" => run(dir, &[tool, "install", "--frozen-lockfile", "--ignore-scripts"], &[]),
                    _ => run(dir, &["yarn", "install"], &[]),
                });
                plan.tests = Some(run(dir, &[tool, "run", &test], &[]));
            }
        }
        ("crates.io", _) => {
            for v in versions {
                // Each installed release line has its own fix.
                let to = plan.vulns.iter().filter_map(|x| x.fix_for(eco, name, v)).max_by(|a, b| version::compare(a, b));
                if let Some(to) = to {
                    steps.push(run(dir, &["cargo", "update", "-p", &format!("{name}@{v}"), "--precise", &to], &[]));
                }
            }
            plan.tests = Some(run(dir, &["cargo", "test"], &[]));
        }
        ("PyPI", _) => {
            let at_least = format!("{name}>={fix}");
            match file {
                "uv.lock" if direct && !dev => steps.push(run(dir, &["uv", "add", &at_least], &["--no-sync"])),
                "uv.lock" => steps.push(run(dir, &["uv", "lock", "--upgrade-package", name], &[])),
                "poetry.lock" if direct && !dev => steps.push(run(dir, &["poetry", "add", "--lock", &at_least], &["--no-interaction"])),
                "poetry.lock" => steps.push(run(dir, &["poetry", "update", "--lock", name], &["--no-interaction"])),
                "pdm.lock" => steps.push(run(dir, &["pdm", "update", "--no-sync", name], &[])),
                "Pipfile.lock" => steps.push(run(dir, &["pipenv", "upgrade", &at_least], &[])),
                _ => {
                    if std::fs::read_to_string(at.join(file)).is_ok_and(|t| t.contains("--hash=")) {
                        plan.blocked = Some(format!("{file} lists checksums, so generate it again with the tool that wrote it"));
                    }
                    for v in versions {
                        steps.push(Step::Requirement { file: lock.into(), name: name.into(), from: v.to_string(), to: fix.into() });
                    }
                }
            }
            if matches!(file, "uv.lock") && std::fs::read_to_string(at.join(file)).is_ok_and(|t| t.contains("name = \"pytest\"")) {
                plan.tests = Some(run(dir, &["uv", "run", "pytest"], &[]));
            }
        }
        ("Go", _) => {
            let v = if fix.starts_with('v') { fix.to_string() } else { format!("v{fix}") };
            steps.push(run(dir, &["go", "get", &format!("{name}@{v}")], &[]));
            steps.push(run(dir, &["go", "mod", "tidy"], &[]));
            plan.tests = Some(run(dir, &["go", "test", "./..."], &[]));
        }
        ("RubyGems", _) => steps.push(run(dir, &["bundle", "lock", "--conservative", "--update", name], &[])),
        ("Packagist", _) => {
            steps.push(run(dir, &["composer", "update", name, "--with-dependencies"], &["--no-install", "--no-scripts", "--no-plugins", "--no-interaction"]))
        }
        _ => {}
    }
}

fn path(dir: &str, sub: &str) -> String {
    [dir, sub].iter().filter(|s| !s.is_empty()).copied().collect::<Vec<_>>().join("/")
}

/// Folders below `at` whose package.json lists `name`, and whether it does so with an exact version.
fn declaring(at: &Path, name: &str) -> Vec<(String, bool)> {
    let walker =
        WalkBuilder::new(at).parents(false).filter_entry(|e| e.depth() == 0 || !crate::shared::paths::is_skipped(&e.file_name().to_string_lossy())).build();
    let mut out: Vec<(String, bool)> = walker
        .flatten()
        .filter(|e| e.file_name() == "package.json")
        // A nested project with its own lockfile is updated on its own.
        .filter(|e| {
            e.path().parent() == Some(at)
                || !["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock"].iter().any(|l| e.path().with_file_name(l).exists())
        })
        .filter_map(|e| {
            let v: Value = serde_json::from_slice(&std::fs::read(e.path()).ok()?).ok()?;
            let range = ["dependencies", "devDependencies", "optionalDependencies"].iter().find_map(|k| v[*k][name].as_str())?;
            let sub = e.path().parent()?.strip_prefix(at).ok()?.to_string_lossy().replace('\\', "/");
            Some((sub, range.starts_with(|c: char| c.is_ascii_digit())))
        })
        .collect();
    out.sort();
    out
}

fn js_test(at: &Path) -> Option<String> {
    let v: Value = serde_json::from_slice(&std::fs::read(at.join("package.json")).ok()?).ok()?;
    v["scripts"]["test"].as_str().filter(|t| !t.is_empty() && !t.contains("no test specified")).map(|_| "test".into())
}

impl Plan {
    /// What the window shows, including why the app cannot run it when a tool is missing.
    pub fn view(&self) -> PlanView {
        let commands = self.steps.iter().all(|s| matches!(s, Step::Run { .. })) && !self.steps.is_empty();
        let steps: Vec<String> = self.steps.iter().map(Step::show).collect();
        // Every step starts from the folder itself.
        let joined = steps.iter().map(|s| if steps.len() > 1 && s.starts_with("cd ") { format!("({s})") } else { s.clone() });
        let missing = self.steps.iter().chain(&self.tests).find_map(|s| match s {
            Step::Run { args, .. } if tools::find(&args[0]).is_none() => Some(format!("{} is not installed, or not on your PATH", args[0])),
            _ => None,
        });
        PlanView {
            title: self.title.clone(),
            command: commands.then(|| joined.collect::<Vec<_>>().join(" && ")),
            tests: self.tests.as_ref().map(Step::show),
            blocked: self
                .blocked
                .clone()
                .or(missing)
                .or_else(|| (!in_git(&self.root)).then(|| "This folder is not in a git repository, so there is no branch to work on".into())),
            steps,
        }
    }

    /// A new run of this plan, as it is shown while it runs.
    pub fn start(&self) -> FixRun {
        let id = format!("{:x}", now_millis());
        FixRun { title: self.title.clone(), folder_id: self.folder_id.clone(), status: "running".into(), started: now(), id, ..Default::default() }
    }
}

fn in_git(root: &Path) -> bool {
    root.ancestors().any(|d| d.join(".git").exists())
}

/// What a running fix reports: the branch it made, a message for the user, or a line of output.
pub enum Event {
    Branch(String),
    Message(String),
    Line(String),
}

/// How a run ended: status and message.
pub type End = (&'static str, String);

/// Runs a plan in a temporary worktree and commits the result on a new branch, so that the user's checkout is never
/// touched. Stops when `cancel` turns true.
pub async fn execute(plan: Plan, tests: bool, temp: PathBuf, mut cancel: watch::Receiver<bool>, tell: impl Fn(Event)) -> End {
    match work(&plan, tests, &temp, &mut cancel, &tell).await {
        Ok(end) => end,
        Err(e) => ("error", e),
    }
}

/// Git without the user's hooks: they may need installed packages, or start a second test run.
async fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let hooks = if cfg!(windows) { "core.hooksPath=NUL" } else { "core.hooksPath=/dev/null" };
    let all: Vec<&str> = ["-c", hooks, "-c", "commit.gpgsign=false"].iter().chain(args).copied().collect();
    tools::output("git", &all, dir, Duration::from_secs(120)).await.map(|o| o.trim().to_string())
}

async fn work(plan: &Plan, tests: bool, temp: &Path, cancel: &mut watch::Receiver<bool>, tell: &impl Fn(Event)) -> Result<End, String> {
    if let Some(b) = &plan.blocked {
        return Err(b.clone());
    }
    let top = PathBuf::from(git(&plan.root, &["rev-parse", "--show-toplevel"]).await.map_err(|_| "This folder is not in a git repository")?);
    let root = std::fs::canonicalize(&plan.root).map_err(|e| e.to_string())?;
    let top = std::fs::canonicalize(&top).map_err(|e| e.to_string())?;
    let prefix = root.strip_prefix(&top).map_err(|_| "This folder is not in a git repository")?.to_path_buf();
    for f in &plan.files {
        let file = prefix.join(f).to_string_lossy().replace('\\', "/");
        if git(&top, &["cat-file", "-e", &format!("HEAD:{file}")]).await.is_err() {
            return Err(format!("{f} is not committed yet, or belongs to another repository, so a branch can't contain it"));
        }
    }

    let slug: String = plan.title.to_lowercase().chars().map(|c| if c.is_alphanumeric() || c == '.' { c } else { '-' }).collect();
    let slug = slug.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-").trim_matches('.').replace("..", ".");
    let base = format!("situation-board/{slug}");
    let mut branch = base.clone();
    for n in 2.. {
        if git(&top, &["show-ref", "--verify", "--quiet", &format!("refs/heads/{branch}")]).await.is_err() {
            break;
        }
        branch = format!("{base}-{n}");
    }
    tell(Event::Message("Creating a branch".into()));
    let tree = temp.to_string_lossy().into_owned();
    git(&top, &["worktree", "add", "-b", &branch, &tree, "HEAD"]).await.map_err(|e| format!("The branch could not be created: {e}"))?;

    let result = change(plan, &temp.join(&prefix), &branch, cancel, tell).await;
    let end = match &result {
        Ok(()) if tests && plan.tests.is_some() => {
            tell(Event::Branch(branch.clone()));
            test(plan, &temp.join(&prefix), cancel, tell).await
        }
        Ok(()) => {
            tell(Event::Branch(branch.clone()));
            ("done", "The change is committed. Tests were not run".into())
        }
        Err(e) => ("error", e.clone()),
    };
    let _ = git(&top, &["worktree", "remove", "--force", &tree]).await;
    if temp.exists() {
        let _ = std::fs::remove_dir_all(temp);
        let _ = git(&top, &["worktree", "prune"]).await;
    }
    if result.is_err() {
        // Created above and without any commit of its own.
        let _ = git(&top, &["branch", "-D", &branch]).await;
    }
    Ok(end)
}

async fn change(plan: &Plan, dir: &Path, branch: &str, cancel: &mut watch::Receiver<bool>, tell: &impl Fn(Event)) -> Result<(), String> {
    for s in &plan.steps {
        apply(s, dir, cancel, tell, STEP_LIMIT).await?;
    }
    let mut left = remaining(plan, dir);
    if !left.is_empty() && !plan.retry.is_empty() {
        for s in &plan.retry {
            apply(s, dir, cancel, tell, STEP_LIMIT).await?;
        }
        left = remaining(plan, dir);
    }
    if !left.is_empty() {
        return Err(format!(
            "{} would still be installed, because another package asks for it. Update that package first, or override the version",
            left.join(" and ")
        ));
    }
    git(dir, &["add", "-u"]).await?;
    if git(dir, &["diff", "--cached", "--quiet"]).await.is_ok() {
        return Err("The last commit already contains this fix. Your folder may have older files than the commit".into());
    }
    git(dir, &["commit", "-m", &plan.title]).await.map_err(|e| format!("The change could not be committed to {branch}: {e}"))?;
    Ok(())
}

async fn test(plan: &Plan, dir: &Path, cancel: &mut watch::Receiver<bool>, tell: &impl Fn(Event)) -> End {
    if let Some(p) = &plan.prepare {
        tell(Event::Message("Installing packages for the tests".into()));
        if let Err(e) = apply(p, dir, cancel, tell, STEP_LIMIT).await {
            return ("failed", format!("The change is committed, but the tests could not start: {e}"));
        }
    }
    tell(Event::Message("Running your tests".into()));
    match apply(plan.tests.as_ref().unwrap(), dir, cancel, tell, TEST_LIMIT).await {
        Ok(()) => ("passed", "The change is committed and your tests pass".into()),
        Err(e) => ("failed", format!("The change is committed, but the tests did not pass: {e}")),
    }
}

async fn apply(step: &Step, dir: &Path, cancel: &mut watch::Receiver<bool>, tell: &impl Fn(Event), limit: Duration) -> Result<(), String> {
    match step {
        Step::Run { dir: sub, args, quiet } => {
            tell(Event::Line(format!("$ {}", step.show())));
            let all: Vec<&String> = args[1..].iter().chain(quiet).collect();
            let c = tools::command(&args[0], &all, &dir.join(sub))?;
            let mut last = String::new();
            let ok = tools::stream(c, limit, cancel, |l| {
                let l = tools::plain(&l);
                if !l.trim().is_empty() {
                    last = l.trim().chars().take(200).collect();
                }
                tell(Event::Line(l));
            })
            .await
            .map_err(|e| format!("{} {e}", args[0]))?;
            if ok { Ok(()) } else { Err(format!("{} ended with an error. Last line: {last}", args[..args.len().min(2)].join(" "))) }
        }
        Step::Requirement { file, name, from, to } => {
            tell(Event::Line(step.show()));
            edit(&dir.join(file), |text| requirement(text, name, from, to))
        }
        Step::Action { file, name, from, to } => {
            let (sha, tag) = commit_of(name, to, dir).await?;
            tell(Event::Line(format!("{name}: {tag} is commit {sha}")));
            edit(&dir.join(file), |text| pin(text, name, from, &sha, &tag))
        }
    }
}

fn edit(file: &Path, change: impl Fn(&str) -> String) -> Result<(), String> {
    let text = std::fs::read_to_string(file).map_err(|e| format!("{} can't be read: {e}", file.display()))?;
    std::fs::write(file, change(&text)).map_err(|e| format!("{} can't be changed: {e}", file.display()))
}

fn each_line(text: &str, f: impl Fn(&str) -> Option<String>) -> String {
    text.split_inclusive('\n')
        .map(|l| {
            let body = l.trim_end_matches(['\n', '\r']);
            f(body).map_or_else(|| l.to_string(), |n| n + &l[body.len()..])
        })
        .collect()
}

fn requirement(text: &str, name: &str, from: &str, to: &str) -> String {
    each_line(text, |l| {
        let (left, right) = l.split_once("==")?;
        let own = left.split('[').next()?.trim();
        let rest = right.trim_start().strip_prefix(from)?;
        (py_name(own) == py_name(name) && !rest.starts_with(|c: char| c.is_alphanumeric() || c == '.')).then(|| format!("{left}=={to}{rest}"))
    })
}

/// `from` is a reference, or the version noted behind a commit.
fn pin(text: &str, name: &str, from: &str, sha: &str, tag: &str) -> String {
    static RE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r#"^(\s*(?:-\s*)?uses:\s*['"]?)([\w.-]+/[\w.-]+)((?:/[^@\s'"]+)?)@([\w./+-]+)(['"]?)\s*(?:#\s*(.*))?$"#).unwrap());
    each_line(text, |l| {
        let c = RE.captures(l)?;
        let noted = c.get(6).is_some_and(|m| risks::is_commit(&c[4]) && m.as_str().contains(from.trim_start_matches('v')));
        (&c[2] == name && (&c[4] == from || noted)).then(|| format!("{}{name}{}@{sha}{} # {tag}", &c[1], &c[3], &c[5]))
    })
}

/// Asks GitHub which commit a tag, version or branch points to.
async fn commit_of(name: &str, to: &str, dir: &Path) -> Result<(String, String), String> {
    if !is_safe(name) || !is_safe(to) {
        return Err(format!("{name}@{to} is an unusual reference, so pin it by hand"));
    }
    let url = format!("https://github.com/{name}");
    let out = git(
        dir,
        &[
            "ls-remote",
            "--",
            &url,
            &format!("refs/tags/{to}"),
            &format!("refs/tags/v{to}"),
            &format!("refs/tags/{to}^{{}}"),
            &format!("refs/tags/v{to}^{{}}"),
            &format!("refs/heads/{to}"),
        ],
    )
    .await
    .map_err(|e| format!("GitHub could not be asked about {name}: {e}"))?;
    resolve(&out).ok_or_else(|| format!("{name} has no tag or branch {to}"))
}

fn resolve(listing: &str) -> Option<(String, String)> {
    let mut refs: Vec<(&str, &str)> = listing.lines().filter_map(|l| l.split_once('\t')).filter(|(sha, _)| risks::is_commit(sha)).collect();
    // A `^{}` entry is the commit behind an annotated tag. Tags win over branches, as in workflows.
    refs.sort_by_key(|(_, r)| (!r.starts_with("refs/tags/"), !r.ends_with("^{}")));
    let (sha, r) = refs.first()?;
    Some((sha.to_string(), r.trim_start_matches("refs/tags/").trim_start_matches("refs/heads/").trim_end_matches("^{}").to_string()))
}

/// Versions that are still installed and affected.
fn remaining(plan: &Plan, dir: &Path) -> Vec<String> {
    let mut out = vec![];
    for c in &plan.checks {
        match projects::parse(&dir.join(&c.lockfile), &[]) {
            Ok(p) => {
                for p in p.packages.iter().filter(|p| p.name == c.name) {
                    if plan.vulns.iter().any(|v| v.affects(&c.ecosystem, &c.name, &p.version)) {
                        out.push(format!("{} {}", p.name, p.version));
                    }
                }
            }
            Err(e) => out.push(format!("{} (its lockfile can't be read: {e})", c.name)),
        }
    }
    out.sort();
    out.dedup();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn steps(files: &[(&str, &str)], eco: &str, name: &str, lock: &str, versions: &[&str], direct: bool) -> Vec<String> {
        let d = tempfile::tempdir().unwrap();
        for (p, t) in files {
            std::fs::create_dir_all(d.path().join(p).parent().unwrap()).unwrap();
            std::fs::write(d.path().join(p), t).unwrap();
        }
        let mut plan = Plan { root: d.path().into(), ..Default::default() };
        add_steps(&mut plan, eco, name, lock, versions, "2.1.0", direct, false);
        plan.steps.iter().chain(&plan.tests).map(Step::show).collect()
    }

    #[test]
    fn plans_for_javascript() {
        let dep = r#"{"devDependencies":{"a":"2.0.0"},"scripts":{"test":"vitest"}}"#;
        assert_eq!(steps(&[("package.json", dep)], "npm", "a", "package-lock.json", &["2.0.0"], true), ["npm install a@2.1.0 --save-exact", "npm run test"]);
        let ws = [("w/package.json", r#"{"workspaces":["p/*"]}"#), ("w/p/x/package.json", r#"{"dependencies":{"a":"^2"}}"#)];
        assert_eq!(steps(&ws, "npm", "a", "w/package-lock.json", &["2.0.0"], true), ["cd w && npm install a@2.1.0 -w p/x"]);
        assert_eq!(steps(&ws, "npm", "b", "w/package-lock.json", &["2.0.0"], false), ["cd w && npm update b"]);
        assert_eq!(steps(&ws, "npm", "a", "w/pnpm-lock.yaml", &["2.0.0"], true), ["cd w && pnpm update -r a@2.1.0"]);
        assert!(steps(&ws, "npm", "b", "w/yarn.lock", &["2.0.0"], false).is_empty());
    }

    #[test]
    fn rejects_names_that_act_as_options() {
        for bad in ["--x", "a b", "a;b", "$(x)", "../a", "", "a\nb"] {
            assert!(!is_safe(bad), "{bad}");
        }
        assert!(is_safe("@scope/a.b_c-d") && is_safe("github.com/a/b") && is_safe("v1.2.3-rc.1+x"));
        assert_eq!(quote("a>=1"), "'a>=1'");
    }

    #[test]
    fn edits_files_in_place() {
        let t = "Django[argon2] == 4.0.1  # web\r\ndjango-x==4.0.1\nother==4.0\n";
        assert_eq!(requirement(t, "django", "4.0.1", "4.2"), "Django[argon2] ==4.2  # web\r\ndjango-x==4.0.1\nother==4.0\n");
        let sha = "34e114876b0b11c390a56381ad16ebd13914f8d5";
        let w = format!("  - uses: a/b/sub@v3 # old\n  - uses: \"a/b@{sha}\" # v3.0.1\n  - uses: a/bc@v3");
        let new = "11d5960a326750d5838078e36cf38b85af677262";
        assert_eq!(pin(&w, "a/b", "v3", new, "v4.1"), format!("  - uses: a/b/sub@{new} # v4.1\n  - uses: \"a/b@{new}\" # v4.1\n  - uses: a/bc@v3"));
        let list = format!("{sha}\trefs/tags/v4\n{new}\trefs/tags/v4^{{}}\n{sha}\trefs/heads/v4");
        assert_eq!(resolve(&list), Some((new.into(), "v4".into())));
    }

    /// Uses real git, but no package manager and no network.
    #[tokio::test]
    async fn works_on_a_branch_only() {
        let d = tempfile::tempdir().unwrap();
        let repo = d.path().join("repo");
        std::fs::create_dir_all(repo.join("api")).unwrap();
        let g = |args: &'static [&'static str]| {
            let repo = repo.clone();
            async move { git(&repo, args).await }
        };
        g(&["init", "-q", "-b", "main"]).await.unwrap();
        g(&["config", "user.email", "test@example.com"]).await.unwrap();
        g(&["config", "user.name", "Test"]).await.unwrap();
        std::fs::write(repo.join("api/requirements.txt"), "django==4.0.1\n").unwrap();
        let mut plan = Plan {
            title: "Update django to 4.2".into(),
            root: repo.join("api"),
            steps: vec![Step::Requirement { file: "requirements.txt".into(), name: "django".into(), from: "4.0.1".into(), to: "4.2".into() }],
            checks: vec![Check { lockfile: "requirements.txt".into(), ecosystem: "PyPI".into(), name: "django".into() }],
            vulns: vec![crate::features::packages::parse_vuln(
                &serde_json::json!({"id": "X", "affected": [{"package": {"ecosystem": "PyPI", "name": "django"},
                "ranges": [{"type": "ECOSYSTEM", "events": [{"introduced": "0"}, {"fixed": "4.2"}]}]}]}),
            )],
            files: vec!["requirements.txt".into()],
            ..Default::default()
        };
        let (_tx, rx) = watch::channel(false);
        let go = |p: &Plan| execute(p.clone(), true, d.path().join("tree"), rx.clone(), |_| {});
        assert_eq!(go(&plan).await.0, "error"); // nothing committed yet
        g(&["add", "."]).await.unwrap();
        g(&["commit", "-qm", "x"]).await.unwrap();
        std::fs::write(repo.join("api/requirements.txt"), "django==4.0.1\nmine==1\n").unwrap();

        assert_eq!(go(&plan).await.0, "done");
        assert_eq!(g(&["show", "situation-board/update-django-to-4.2:api/requirements.txt"]).await.unwrap(), "django==4.2");
        assert_eq!(go(&plan).await.0, "done");
        assert!(g(&["rev-parse", "situation-board/update-django-to-4.2-2"]).await.is_ok());
        // The checkout keeps its branch and its uncommitted change.
        assert_eq!(std::fs::read_to_string(repo.join("api/requirements.txt")).unwrap(), "django==4.0.1\nmine==1\n");
        assert_eq!(g(&["branch", "--show-current"]).await.unwrap(), "main");

        // A change that does not help leaves no branch and no worktree behind.
        plan.title = "Other".into();
        plan.steps = vec![Step::Requirement { file: "requirements.txt".into(), name: "django".into(), from: "4.0.1".into(), to: "4.1".into() }];
        let end = go(&plan).await;
        assert!(end.0 == "error" && end.1.contains("django 4.1"), "{end:?}");
        assert!(g(&["rev-parse", "--verify", "situation-board/other"]).await.is_err());
        assert_eq!(g(&["worktree", "list"]).await.unwrap().lines().count(), 1);
        assert!(!d.path().join("tree").exists());
    }
}
