# Threat Board

A desktop app that tells you which published vulnerabilities reach your code, and keeps the security news next to it.

![The overview with demo data: the threat level, open findings by severity, a card per project with its next fix, the packages several projects share, tracked software, the daily summary and live intel](docs/overview.png)

The screenshots show the app's [demo data](#the-overview), not real projects.

## The overview

The start screen always shows the situation across all your projects; it has no project menu. The Board and the project detail narrow to one project.

- **Threat level** and **open findings** by severity, with what changed since you last looked.
- **Projects** (the default): a card per project, most at risk first, with its worst finding, its open findings by severity, how their number moved over the last two weeks, and the one thing to do next. Beside them, the vulnerable packages that several projects share, with the version that fixes all of them. The two-week trend is worked back from the log of findings that appeared or were resolved, which the briefings use too.
- **Exposure map**, under Projects · Map. Every dot is an installed package. The farther it sits from its project, the deeper the dependency. Vulnerable packages are lit in their severity colour, and one that several projects share is joined to each of them. Two layouts, remembered between restarts:
  - **Globe:** drag to turn it, and scroll to zoom in. The closer you look, the more it names: first findings, then direct packages, then every package with its version. Clicking a project morphs the globe into one of that project alone, and "Open <project>" opens its detail; the rest of the screen stays on all projects.
  - **Flat:** one radar of dependency rings for all projects, with their emblems clustered in the middle. A package that several projects share is drawn once, with a line to each of them.
- **Daily summary** and **live intel**: the latest briefing, and the news that concerns your code.
- **Act now**: the most urgent findings, with their fix.

The rail on the left leads to the Board (every finding in lists), Exposure history, Briefings, the Situation room and Settings. Settings, Appearance picks one of five colour themes (Teal, Violet, Lime, Magenta, Graphite) and dark, light or the system's mode; the sun or moon in the title bar switches dark and light too. The choice is kept on this computer.

For screenshots, Settings, Appearance can show **demo data** instead of your projects: five made-up projects (storefront, billing-api, ledger-service, insights and docs-site) with real, well-known advisories such as Log4Shell, made-up news, briefings and history. Your projects are still checked in the background, and nothing can be dismissed, fixed or changed until you turn it off. The switch is kept between restarts.

## The board

![The board with demo data: the threat level, findings by severity, the top action, the daily summary, the table of vulnerable packages and the live intel stream](docs/board.png)

Every finding in lists, for all projects or the one chosen at the top. The threat level, the open findings by severity and the top action lead, then the daily summary and what changed since you last marked the board as seen. **Exposure** lists the vulnerable packages, most urgent first, with the installed version and the fix, the severity, the advisory, how the package gets in (direct, or transitive, and how often your code imports it) and the project. Filter them by Act now, In your code, Indirect or Dev only, or switch to Other risks and Containers. **Live intel** runs beside it, grouped by how soon to act: Act now, Today, This week.

## Situation room

![The situation room with demo data: the threat level and its numbers in a column on the left, the exposure globe with five projects and two callouts, the live intel down the right edge and the daily summary at the bottom](docs/situation-room.png)

A screen for a second monitor (⌘5): the exposure globe of every project fills it, with the threat level, the open findings by severity and the key numbers of the [security posture](#security-posture) in a column on its left, the live intel about your code streams down the right edge, and the daily summary closes it at the bottom. Everything sits on one surface, divided only by thin lines. Click a severity to open the Board filtered to it, a report or a dot to open its details, and a project to bring the globe to it.

## Run it

```sh
pnpm install
pnpm tauri dev      # development
pnpm tauri build    # installable app
pnpm install:app    # build a release and install it
```

`pnpm install:app` puts the app in `/Applications` on macOS (or `~/Applications` when that is not writable), replacing the copy there. A running copy is quit first and started again afterwards. The app used to be called Situation Board: a copy installed under that name is quit and removed, and the new one keeps its projects, settings and sign-ins. On Windows and Linux it builds the installers and prints where they are.

Needs Node, pnpm and Rust.

## Updates

No builds are published: releases on GitHub carry the source and release notes only, you build the app from a clone of this repository, and CI only runs the tests. To update, pull the latest changes and run `pnpm install && pnpm install:app` again.

Once a day the app asks GitHub for the latest release of this repository. When it is newer than the version you run, you get a notification (once per version) and the status bar says "Version 0.6.0 is out · See what's new", which opens the release notes. The app installs nothing itself. Turn the check off under Settings, Checks & alerts. Development builds never check.

## GitHub repositories

"Add a project" takes a folder on this computer or monitors a GitHub repository by name (`owner/name`) or link, on its default branch or one you name. Public repositories work without signing in; private ones need a GitHub sign-in (Settings, GitHub):

- **Sign in with GitHub**: GitHub's device sign-in. The app shows a code, you enter it on github.com and approve. Only in builds that set `SITUATION_BOARD_GITHUB_CLIENT_ID` (see below).
- **Use my gh login**: takes the token of the [gh](https://cli.github.com) tool, when it is signed in to github.com.
- **A token**: a fine-grained token with read-only access to Contents and Metadata.

The token is kept in the system keychain. Once signed in, "Choose from your repositories" lists what the account can read.

The app keeps its own copy of each repository in `repos/` in its data directory: a clone without the contents of old files. At each check it asks GitHub whether the branch moved, which does not count against the rate limit when nothing changed, and fetches only then. Old lockfiles for the exposure history are downloaded in one request when the history is read. The token reaches git through environment variables, so it is not written into the copy's configuration or shown on a command line. Removing the project deletes the copy.

Everything else works as for a folder: ranking, import tracing, affected functions, secrets, history and exports. The differences:

- File links open the file on GitHub, at the commit that was checked.
- Fixes are not applied: the plan shows the command to run in your own checkout.
- The copy is not watched for changes; the check interval in Settings sets how soon new commits are seen.

### Building with device sign-in

Register a [GitHub App](https://github.com/settings/apps/new) with "Enable Device Flow" on, no webhook, and the repository permissions Contents and Metadata set to read-only. Turn off "Expire user authorization tokens", as the app cannot refresh them without a client secret. Install the app on the accounts and organisations whose repositories you want to monitor. Then build with its client id:

```sh
SITUATION_BOARD_GITHUB_CLIENT_ID=Iv23li… pnpm install:app
```

The client id is public; no client secret is needed or used.

## How findings are ranked

Every installed version found in a lockfile is checked against [OSV](https://osv.dev). Each match is then placed by how close it is to your code:

| Group | Rule |
| --- | --- |
| Act now | Malicious package, or a runtime dependency that CISA lists as exploited, or one you use directly that is rated critical or has at least a 50% EPSS score (unless your code was searched and names none of the affected functions), or a high one whose affected function your code names |
| In your code | Runtime dependency you declare or import |
| Indirect | Runtime dependency that only another package needs |
| Development only | Reachable only through dev dependencies, or a maintenance notice |

"Imported" means that an import statement was found. A missing import does not prove that a package is unused.

### Affected functions

Some advisories name the functions that hold the flaw: Go advisories nearly always, RustSec advisories often, others rarely. For those, the files that import the package (tests left out) are searched for the function names, on your computer. Each advisory then says either "Your code calls `Serve`", with links to the lines, or that none of the importing files names them.

- A call moves a high-rated finding to Act now.
- No call keeps a critical finding out of Act now, but in "In your code": a call can still go through another package, a renamed import or reflection, so it is weaker evidence than a call.
- A finding dismissed as unreachable opens again when an affected function shows up in the code.

The search goes by name, not by type: an unrelated method with the same name counts as a call.

## Other risks

| Risk | How it is found |
| --- | --- |
| Leaked secrets | Known key formats in files git does not ignore. Checked on your computer; only a short, masked prefix is kept. The git history is searched too, see [Secrets in the git history](#secrets-in-the-git-history) |
| Code | Lines of your own code that often lead to vulnerabilities: shell commands and SQL built from strings, HTML from variables, TLS certificate checks turned off, unsafe deserialization, request data passed to `eval` or `system`, debug mode on. See [Code scanning](#code-scanning) |
| Actions | GitHub Actions that follow a branch or tag instead of a commit. Known vulnerabilities in actions are listed with the packages |
| Pipeline | Unsafe patterns in GitHub workflows and composite actions. See [Pipeline](#pipeline) |
| Infrastructure | Unsafe settings in Dockerfiles, Compose files, Kubernetes manifests and Terraform. See [Infrastructure](#infrastructure) |
| Endpoints | What your own websites and APIs give away, and certificates about to end. See [Your endpoints](#your-endpoints) |
| Repository | Settings of the project's GitHub repository. See [Repository settings](#repository-settings) |
| Install cooldown | npm, pnpm, Bun and uv projects that set no minimum age for new packages. Most malicious releases are taken down within days, so waiting a week keeps nearly all of them out. A note, not a problem: it never notifies. A setting in your home folder is not seen |
| New releases | Installed versions published in the last 7 days, because most malicious releases are found within days |
| End of life | Node.js, Python, Debian, Django and others that no longer get security fixes, from [endoflife.date](https://endoflife.date) |
| Install scripts | npm packages that run a script when they are installed |
| Containers | Images in Dockerfiles and compose files. System packages are checked when [Trivy](https://trivy.dev) is installed |
| MCP servers | Servers in `.mcp.json`, `.cursor/mcp.json` and `.vscode/mcp.json` that are fetched without a pinned version (`npx pkg`, `uvx pkg`, a Docker tag), or reached over plain `http://` |
| Past exposure | A version that GitHub or OSV lists as malicious and that a lockfile held earlier in the git history, even if it is gone now |
| Lookalike names | A direct dependency whose name is one typo from a widely used package (`lodahs`, `reqeusts`, `reactdom`), checked on your computer against a built-in list. High when deps.dev says it was first published in the last 180 days, medium otherwise |
| Deprecated | A direct dependency whose installed version, or whole package, its maintainers deprecated, from deps.dev |
| Unmaintained | A direct dependency without a release for over two years, or whose source repository scores below 3 of 10 on [OpenSSF Scorecard](https://scorecard.dev), from deps.dev |
| Maintainers | A direct npm dependency whose installed version was published by an account that was not a maintainer of the version before it, or without the trusted publishing or provenance the version before had. High when the version is less than 30 days old. See [Maintainers](#maintainers) |

### Pipeline

Attackers go after CI as much as after code: a workflow holds the repository's secrets and a token that can push. Every workflow in `.github/workflows` and every `action.yml` is read on your computer for:

| Pattern | Severity |
| --- | --- |
| **Pull request code run with secrets**: a `pull_request_target` or `workflow_run` workflow that checks out the pull request's own code. Anyone who opens a pull request can read the secrets or push | Critical |
| **Script injection**: an issue or pull request title or body, a comment, a branch name or a commit message pasted into a `run:` script or into `actions/github-script` through `${{ }}`, where shell code in it runs | High when strangers can set it off (issues, comments, pull requests), moderate otherwise |
| **Self-hosted runner for pull requests**: a strangers' pull request can run code on your machine. Left out for private repositories monitored from GitHub | Moderate |
| **The token can write everything**: `permissions: write-all` | Moderate when strangers can set it off, low otherwise |
| **Publishing with a long-lived token**: `npm publish`, `twine upload`, `cargo publish` and the like with a registry token kept as a secret, instead of trusted publishing | Low |
| **No token permissions set**: the token gets the repository's default, which is often write access | Low when strangers can set it off; a note otherwise |

The checks read the YAML, so they can't see what an action does inside or which repository settings apply (such as whether outside contributors need approval to run workflows).

### Infrastructure

Read on your computer with the app's own rules; no cloud account or cluster is asked, and no other tool is needed.

| File | What is looked for |
| --- | --- |
| Dockerfile | Runs as root, passwords in `ENV` or build arguments, scripts piped from the internet into a shell |
| Compose | Privileged containers, the Docker socket or the host's namespaces handed to a container, dangerous capabilities, database ports published on every interface, passwords written out |
| Kubernetes | Privileged or root containers, host paths and namespaces, roles that may do everything, secrets in manifests, databases behind a public load balancer, ingresses without TLS |
| Terraform (AWS, Google Cloud, Azure) | Public buckets, databases and administration ports open to `0.0.0.0/0`, IAM policies with wildcards, passwords in the code, databases reachable from the internet or unencrypted, public functions, state files in the repository |

Files under test and example folders count as low. Helm templates, and values that Terraform takes from variables or modules, are not resolved, so nothing found there does not mean nothing is wrong.

### Secrets in the git history

A key that was committed and deleted later is still in every clone. The app reads what each commit on every branch of a local folder added, once per commit, with the same rules as for files. Lockfiles and minified files are left out, and reading stops after five minutes per check. When that happens the posture's coverage says that only part was read. Only the masked prefix, the file, the commit and its date are kept. The advice is always to revoke the key: rewriting the history does not reach the copies. Repositories monitored on GitHub are not searched, because the app keeps only their current files. Turn it off under Settings, Checks & alerts.

### Repository settings

Off by default. When it is on and you are signed in to GitHub, the app asks once a day about the repository of each project: whether the default branch is protected and needs a review, whether workflows get a token that may write or may approve pull requests, whether secret scanning and push protection are on, deploy keys that can write or were not used for a year, and people outside the organisation who can push. It only reads. Most of these answers need admin access and a token with read access to Administration; what could not be read is listed in the posture's coverage.

### Code scanning

Every scan also reads each project's own source files (JavaScript and TypeScript, Python, Go, Rust, Java, Kotlin, Ruby and PHP) with 33 rules built into the app. They look at one line at a time, so they cannot tell whether outside data reaches the line: each finding is a place to check, not proof. `dangerouslySetInnerHTML` and `v-html` only count as low unless a sanitiser is called next to them, and anything found only in tests or examples counts as low. Folders such as `node_modules`, `dist` and `vendor`, minified files and comments are skipped.

When [Opengrep](https://github.com/opengrep/opengrep), the open-source fork of Semgrep, is installed, the app also runs it on each project once a day, or at most every 15 minutes when you press Check now, with the community rules from [opengrep-rules](https://github.com/opengrep/opengrep-rules). It understands the code's structure and covers more languages and frameworks. The rules are downloaded from GitHub once a week into the app's data folder; Opengrep itself never contacts a server. Only rules about security count: the pack also holds rules on style, portability and correctness, which flag thousands of lines in a typical project. Results rated informational or low confidence are left out too, and where Opengrep flags a line, the app's own rule for that line is not shown twice. All findings of one rule in a project form one entry that lists each place, up to 25. A rule that flags more than 50 places in one project is matching a habit of the code base rather than a mistake, so it counts as moderate at most. To silence a rule in one project, dismiss its entry.

Turn code scanning off under Settings, Checks & alerts, or for one project in its [settings](#project-settings).

### Package health

Lookalike names, deprecations, release dates and Scorecard scores are signs of trouble before any advisory exists. The app asks [deps.dev](https://deps.dev) about each direct dependency and each vulnerable package at most once a week: the package's versions and release dates, its latest version and source repository, and that repository's OpenSSF Scorecard. Turn it off under Settings, Checks & alerts; lookalike names are still checked on your computer.

### Maintainers

A taken-over package, or one published with a stolen token, looks like any other new version, until you ask who published it. For each direct npm dependency, the app asks the npm registry about the installed version and the version published before it (which deps.dev names), each version once, since who published a version never changes. It warns when:

- **A new maintainer** published the installed version: an account that was not among the maintainers of the version before.
- **Provenance was lost**: the version before was published from CI through trusted publishing or with a provenance attestation, and the installed one was published from an account's token without either. Worms that steal npm tokens publish this way.

A version less than 30 days old counts as high, as a problem may not have been noticed yet. Most such changes are a planned handover or a manual release; the finding says how to compare the two versions (`npm diff`). Moving to trusted publishing is not reported. PyPI and crates.io do not say who could publish a version before, so only npm is checked. It runs with package health and is turned off with it.

### Upgrade risk

Each fix says how big the step is: a patch, minor or major upgrade from the highest installed version, and whether semver allows it to break things (a new major, or any step before 1.0). It links the release notes, on GitHub when deps.dev knows the source repository, and names the newest release when it is further than the fix.

## Exposure history

When a package turns out to be malicious, the question is whether a project ever had it, not only whether it has it now. The app reads the last 400 changes of each lockfile from the git history of the checked-out branch (first parent), plus uncommitted changes, and records when each version arrived and left. Only the local repository is read.

- The Exposure history screen (⌘3) answers "was `pkg` 1.2.3 or `>= 1.0, < 1.4.2` in any lockfile between these dates?", with whether the lockfile marked it as running an install script (npm lockfiles only).
- Every check compares the history with GitHub's list of malicious packages. Versions that left a lockfile in the last 90 days are also checked against OSV's malicious package reports (`MAL-` ids), which cover more registries and stay findable after GitHub's list moves on. A match that is no longer installed is shown under Other risks as Past exposure and notifies like other urgent findings.

Times are commit times, not install times. Other branches and installs that were never committed are not seen.

## This computer

Attacks on developers go after the machine more than the project: they steal registry and cloud tokens and spread through editor extensions. With "Check this computer" on (Settings, Checks), every check also reads:

| What | Where |
| --- | --- |
| Credentials kept in plain files | `~/.npmrc`, `~/.pypirc`, `~/.aws/credentials`, `~/.git-credentials`, `~/.netrc`, `~/.config/gh/hosts.yml`, `~/.docker/config.json`, `~/.kube/config`, Google Cloud application credentials, and SSH keys without a passphrase. Only the kind, file and line are kept, never the value |
| Global tools | npm global packages, pipx and uv tools, `cargo install` crates. Checked against OSV and ranked like a project's packages, under "This computer" |
| Editor extensions | VS Code, Cursor, Windsurf and VSCodium extensions that arrived in the last 7 days. With "Look up editor extensions in their marketplace" on (off by default), also extensions the marketplace no longer lists, and ones from an unverified publisher with under 1,000 installs |
| MCP servers | Claude, Claude Code, Cursor, Windsurf, VS Code and Gemini settings: unpinned servers, plain `http://`, and keys written into the settings. Servers pinned to an npm or PyPI version are checked against OSV |

Homebrew, Go binaries and extensions from the marketplaces have no vulnerability data in OSV and are not checked for vulnerabilities.

This computer appears on the exposure globe next to the projects, and its findings count under "What changed" like a project's.

## Project settings

Everything that belongs to one project is on its own settings page: "Project settings" on the project's page, or "Project settings…" in the project menu.

- **General**: the name shown in the app, its importance, the folder or repository, reports to export, and removing it. Of findings that are equally urgent, those of critical projects come first and those of projects of low importance last. Importance never changes how severe a finding is.
- **Checks**: code scanning, secrets in the git history, GitHub repository settings and package health each follow the general setting (Settings, Checks & alerts) or are on or off for this project only. Findings of a check that is off leave the board, and the project's coverage says that it is off.
- **Software**, **Services** and **Endpoints**: what the project relies on and runs, described below.

Removing a project also removes its software and endpoints. Its services stay watched.

## Software

Lockfiles don't list the apps, tools and services you rely on: a password manager, Docker, Kubernetes, a cloud provider. Track them in the settings of the project that uses them: pick one of about 70 from the catalog, or name your own. Each project has its own version of it; left empty, the version found on this computer is used.

Software tracked with version 0.7.0 or earlier, which had no projects, moves to the projects whose files name it. The rest waits under "Connect to a project", on the overview and in each project's software, and is still checked until you connect it or stop tracking it.

For tracked software the app watches:

| What | How |
| --- | --- |
| News | Reports from your sources that name it (with the names the catalog knows, such as "AgileBits" for 1Password) show "you use …" in the intel stream and count as concerning you |
| Exploited vulnerabilities | Entries of CISA's Known Exploited Vulnerabilities list whose vendor and product match it are ranked Today, or Act now when your version is affected |
| The vendor's feed | Tracking software from the catalog adds its vendor's security feed, when it has one (Docker, 1Password, Chrome, HashiCorp, Jenkins, Microsoft, Grafana, PostgreSQL, Tailscale, GitLab, Slack, Cloudflare, Kubernetes, Node.js), to your sources; stopping removes it again |
| Vulnerabilities of your version | With a version: OSV for open-source software it knows (Kubernetes, Helm, Terraform, Vault, Grafana, Docker, Git, Ollama and others), and, when "Look up software in the National Vulnerability Database" is on (Settings, Checks & alerts), NVD for the rest. Each is asked at most once a day and when the version changes |
| Support | endoflife.date's support dates, for software it covers: a line out of support is a risk, and so is a newer release of your line |

Its risks appear on the board with the findings of its project, under Software. The project's page lists its software, and the overview shows what needs an update in any project.

The app also suggests software to track, never adds it by itself:

- On this computer, with "Check this computer" on: apps in `/Applications` and `~/Applications` that the catalog knows (their version is read from the app), the command-line tools of the catalog (`docker --version`, `kubectl version --client`, `terraform version` and so on), and the version of macOS.
- In your projects: Kubernetes manifests, Kustomize and Helm charts, Terraform files and their providers (AWS, Azure, Google Cloud, Cloudflare, Vault, Kubernetes), Docker and the database, web server and tool images of Dockerfiles and Compose files, Node.js (`.nvmrc`, `.node-version`, `.tool-versions`, `engines.node` in `package.json`, or a `node` image), and deploy configurations (Vercel, Netlify, Firebase, Fly.io, Cloudflare Workers, Supabase, AWS SAM and CDK, GitHub Actions, GitLab CI, Jenkins).

"Don't suggest" hides a suggestion for good.

## Your endpoints

Add your own websites and APIs in the settings of the project they belong to, under Endpoints. You confirm that it is yours to check. The app sends plain GET requests only.

- **Is it up?** Asked every 5 minutes. A good answer is any success or redirect, or the status and text you set. After a failure it is asked again a minute later, and it counts as down from the second failure in a row; you are told when it goes down and when it is back. When this computer is offline, nothing is counted as down.
- **Its certificate.** A risk from 21 days before it ends, high in the last week.
- **Its setup**, once a day and with Check now: `/.git`, `/.env`, Spring Boot actuator, Apache status, Go profiler and `phpinfo` pages that anyone can open, published source maps, missing protective headers, sign-in cookies without `HttpOnly` or `Secure`, cross-origin access for any site, plain http, and names that point to a hosting service where nobody has claimed them. A file counts only when its content looks like the real thing, and that content is never kept.

The status bar sums your endpoints up, the overview lists them, and on the 3D globe (the overview's map and the Situation room) they stand round it as triangles, coloured by state, each with a line to its project.

These requests look like a scanner's and can show up in your server's logs. The app checks only while this computer is on and awake, so it does not replace a monitoring service. An outage does not change the threat level; findings about the setup do.

## Attack paths

On the overview and a project's detail, "Possible attack paths" puts findings together: from what an outsider can reach (an endpoint you watch, an ingress or load balancer in your files, a pull request), through a weakness (a vulnerable package your code uses, a risky line of code, an exposed file, an open database port), to what they would get (root on the host, wide cloud permissions, a secret, your publish token). Each names the one fix that breaks it, and its steps open the findings behind them.

The links between the steps are inferred from the files of one project, not proven. Treat a path as a place to look first. It is no finding of its own and changes neither the counts nor the threat level. Findings you dismissed are left out.

## Check before you push

The app can check one folder from the command line and end with a code a git hook can act on:

```sh
"/Applications/Threat Board.app/Contents/MacOS/situation-board" check path/to/project
```

It ends with 0 when nothing needs action, 1 when there is an open Act now package or a critical risk, and 2 when it could not check, for example without a network. It asks the same vulnerability databases as the app, opens no window and changes nothing the app saved. Findings you dismissed in the app stay dismissed when the project was added there from the same path.

As a git hook, save this as `.git/hooks/pre-push` and make it executable. It blocks a push only when something was found, so you can still push offline:

```sh
#!/bin/sh
"/Applications/Threat Board.app/Contents/MacOS/situation-board" check .
[ $? -ne 1 ]
```

## Services

Is it you, or is GitHub down? Add the status pages of services you rely on, in the settings of a project or under Settings, Services: pick a common one (GitHub, Jira, Confluence, npm, Cloudflare and others) or enter the address of any status page built with Atlassian Statuspage, incident.io or UptimeRobot (on its own domain, or its full `stats.uptimerobot.com/…` link). Others, such as Slack's and GitLab's own pages, can't be read yet.

A service can belong to one project, to several, or to none. Its page is read once, and its state shows on every project it is connected to. Settings, Services lists all of them and sets their projects.

Each page is read every 5 minutes, and with Check now. The status bar sums them up on every screen, and the overview shows each service with a problem: what its page says, the affected parts and the open incidents with links. In the Situation room they stand round the globe as diamonds, coloured by state, with a line to each of their projects. A page that can't be read is shown as unknown, never as working. An UptimeRobot page shows how many of its monitors are down and which; its announcements are not read. Outages are not security findings, so they don't change the threat level.

## Triage

Dismissing a finding asks for a reason and a date to look at it again (30 days to a year, or never). The app also records what was true at that moment: whether your code imported the package, whether CISA listed it as exploited, and its EPSS score. The finding opens again, with the reason shown, when:

- the review date passes,
- CISA adds it to the exploited list,
- your code starts importing the package, or names one of its affected functions,
- its EPSS score rises by 10 points or more.

Dismissals saved by earlier versions keep their reason and only end when restored.

Each project can be exported from its settings, under General:

- **CycloneDX 1.5 SBOM** with every installed package as a component, and every vulnerability with its analysis (for example `not_affected` / `code_not_reachable` for "Our code doesn't reach it", `in_triage` for open ones).
- **OpenVEX** with one statement per finding: `not_affected` with a justification, or `affected` with what is planned ("Update to 4.17.21 or later", "Risk accepted: …").

The files are written only where you save them.

## Applying a fix

The details of a finding show the command. "Apply on a new branch" runs it in a temporary git worktree, checks in the lockfile that the vulnerable version is gone, and commits to `situation-board/<name>`. Your files and current branch are not touched, nothing is pushed, and git hooks and package install scripts do not run. Running your tests is optional. They run your project's code as usual.

## Project detail

![A project with demo data, its dependencies as paths: a line from the project through the packages that pull in each vulnerable one, with the findings and the intel about the project on the right](docs/project-paths.png)

Open a project from the overview to see it in depth. Like the Situation room, it is one surface: the threat level, the open findings and the posture numbers stand in a column beside a 3D helix of its dependencies, and the findings and the intel about the project run down the right edge. The project sits in the middle, and its installed packages wind round it as a helix in loose shells: the ones the project declares, what those pull in, deeper dependencies, and the ones only needed for development. Drag to turn it and scroll to zoom.

![The same project as a helix: its installed packages wind round it in shells, the vulnerable ones lit with the chain that brings them in](docs/project-helix.png)

Switch the stage from **Helix** to **Paths** to follow up on the findings: each is a line from the project through the packages that pull it in, by depth, to the vulnerable one with its fixed version, and a click opens its details. Each vulnerable package glows in its shell with the chain of packages that brings it in, such as `tailwindcss › fast-glob › micromatch`, so you can see which dependency to update when you do not use the vulnerable one directly. The chain is the shortest one in the lockfile's dependency graph, following runtime dependencies before development ones. It is read from npm, yarn, pnpm and bun lockfiles, `Cargo.lock`, `uv.lock`, `poetry.lock`, `pdm.lock` and `packages.lock.json`; other formats give no chain.

Under it, a line shows the project's **open findings over the last 30 days**, with the ones to act on now as a dashed line under it. After every check the app keeps a point whenever the project's level (Severe, Elevated, Guarded or Clear) or its counts change, in its state on this computer; the overview's "Threat over time" shows those levels and counts in full for all projects together. The history starts with the first check after you update; older levels can't be worked out from what was kept.

### Prompt for your agent

The project detail ends with a prompt you can paste into a coding agent (Claude Code, Cursor or any other) so it fixes the project's findings itself. It is Markdown and covers either the urgent findings (packages to act on now, and other risks rated critical or high) or everything open:

- **How to work:** a new branch and nothing pushed, the project's own package manager and no hand-edited lockfiles, the smallest upgrade that fixes the advisory, updating the dependency at the head of a chain before using overrides, never printing a secret, running the build and tests after each fix, and a summary of what was fixed and what was left.
- **Each vulnerable package,** most urgent first: its advisories with the fixed versions and whether your code calls an affected function, each lockfile and the chain that pulls it in, where your code imports it, the fix with the size of the upgrade and its release notes, and the update command and test command the app would run itself.
- **Each other risk:** what it is, where (file and line), what to do and a link.

New releases (only to watch for a few days) and past exposure (which asks you to replace credentials) are left out, as there is nothing in the code to change. Dismissed findings are left out too. The prompt is written on your computer and only copied to the clipboard; what your agent does with it is up to the agent. It holds package names, file paths and line numbers, never source code, and a secret only by its kind and a short masked prefix.

## Security posture

Counting findings hides how long you have been open to attack. The overview's **Security posture** panel, and each project's detail, put numbers on it in three columns. Everything is worked out on your computer from what the checks already found.

- **Exposure**
  - **Open past their target.** Each tier has a target: Act now within 7 days, In your code within 30, Indirect within 90 (development-only findings have none). For each, how many are open, how many are past it, and the oldest. A vulnerable package's clock starts when a check first sees it open; dismissing it stops the clock without counting as a fix.
  - **Exploited in attacks.** Every installed package CISA lists as exploited, with how many days it has been installed since the listing (or since the app first saw it, if later).
  - **Chance of exploitation.** EPSS gives each vulnerability the chance that it is exploited in the next 30 days. The panel shows the chance that at least one open finding is (1 − the product of 1 − each score) and the most likely one, which says more than a count: twenty findings at 0.1 % matter less than one at 90 %.
  - **Time to fix.** For the fixes of the last 90 days, the median days from first seen to fixed, and how many were within the target.
  - Ages count from the first check after you update to this version; older findings start then. Fixes are kept for 400 days.
- **Supply chain**
  - Installed packages (each name and version once), direct, pulled in by others and development-only, with their ecosystems and the GitHub Actions the workflows run.
  - Packages that run a script when installed.
  - For direct npm dependencies whose publisher is known (from [Maintainers](#maintainers)): how many npm accounts can publish them, how many rest on a single account, and how many were published with trusted publishing or a provenance attestation.
  - **Behind the latest releases** (libyears): for each direct dependency whose dates are known, the time between the installed release and the latest one, added up, and the five furthest behind.
- **Coverage**: the share of installed packages matched against the vulnerability databases, lockfiles that could not be read, dependency files that are not read, projects whose last check failed, and what the app does not look at: checks turned off in Settings, the git history for secrets, other branches, private registries online, and Homebrew, Go binaries and marketplace extensions, which have no vulnerability data.

With more than one project, the panel ends with a table that compares them. The four key numbers (chance of exploitation, findings past their target, exploited packages installed, and the share checked) also sit under the threat level over the dependency helix on each project's detail and over the globe in the situation room, so they are in view without scrolling.

## Weekly report

The overview closes with **Threat over time**: every project's recorded level and open findings together, the worst level of any project at each change. "Save weekly report" writes the last seven days as Markdown, for people who do not run the app: the threat level now and a week ago, open findings and how they moved, new, more urgent and resolved findings, fixes applied, the security posture (findings past their target, exploited packages installed, the chance of exploitation, time to fix, the supply chain and coverage), a table of the projects, what to act on now with the size of each upgrade, and package health. It is written only to the file you choose.

## News sources

The app comes with 42 security news sources, listed in `src-tauri/src/features/intel/feeds.rs`: supply chain research (Socket, Aikido, StepSecurity, Snyk, Sonatype, Endor Labs, OpenSSF and others), advisories from vendors and projects (CISA, RustSec, the Kubernetes CVE feed, GitLab security releases, Node.js and PyPI), vulnerability research (oss-security and Full Disclosure, Project Zero, watchTowr, Trail of Bits, Rapid7 and others) and reporting (Krebs on Security, BleepingComputer, Dark Reading, The Record and others). Sources added in an update are offered once: removing one keeps it removed. Add your own under Settings, Sources: a feed or page address, a Mastodon account, a subreddit or an X account or search.

## Daily briefings

Every day the app writes a briefing about the 24 hours up to a set time (06:00 unless you change it in Settings): findings that appeared, got more urgent or were resolved, what still needs action, lockfile changes in the git history, fixes that were applied, and the news of those hours, the reports about your packages first. Every check logs which findings appeared or were resolved, and the briefing is put together from that log. It is written once your projects were checked after that time, so if the app was closed overnight, it is written soon after you open it. What changed while the app was closed counts at the time it was first noticed. Briefings are kept on this computer in `briefings.json`, next to the app's state, and can be browsed and searched under Briefings. Up to 1,000 are kept, and the event log keeps 90 days.

The app words every briefing itself, so you get one without a model. When a model is available, it also writes a headline and a short summary of the main points.

### The model

The summary is written by Apple Intelligence or a local [Ollama](https://ollama.com) model. The app picks the facts and the model only words them. Sentences with versions or CVE ids that are not in the facts are replaced by the app's own wording. Ollama is only contacted at `127.0.0.1:11434`, and its cloud models are refused. If no local model is available, no summary is written.

Apple Intelligence needs macOS 26 and is reached through a small Swift helper, which `build.rs` compiles with the Xcode command line tools.

## What is read

| Ecosystem | Lockfiles | Import tracing |
| --- | --- | --- |
| npm | `package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lock` | yes |
| Rust | `Cargo.lock` | yes |
| Python | `uv.lock`, `poetry.lock`, `pdm.lock`, `Pipfile.lock`, `requirements*.txt` (only `==` pins) | yes |
| Go | `go.mod` | yes |
| Maven | `pom.xml`: declared dependencies only, with versions from properties, `dependencyManagement` and parent files on disk | no |
| Ruby, PHP, Gradle, NuGet | `Gemfile.lock`, `composer.lock`, `gradle.lockfile`, `packages.lock.json` | no |

A `pom.xml` does not say what its dependencies pull in, so those are not checked; the project says so. Manifests without a supported lockfile, such as `build.gradle`, are listed as gaps in coverage. Files ignored by git and folders such as `node_modules`, `vendor`, `dist` and `target` are skipped.

A changed lockfile triggers a new scan. Everything is checked again on the interval set in Sources. On macOS, closing the window keeps the app monitoring; quit it to stop.

## Services contacted

| Service | What it receives |
| --- | --- |
| OSV | Names and versions of all installed packages and GitHub Actions, including private ones, and of the global tools and pinned MCP servers on this computer when that check is on |
| OSV, for removed versions | Names and versions that left a lockfile in the last 90 days, to find malicious package reports |
| FIRST (EPSS) | CVE ids found in your folders |
| VS Code Marketplace, Open VSX | Ids of your installed editor extensions, at most once a week, when "Look up editor extensions" is on |
| npm, PyPI, crates.io | Name and version of each installed package and global tool, once, to find its release date. Packages from private registries in `.npmrc` are left out. Can be turned off in Settings |
| npm | Name and version of each direct npm dependency and of the version before it, once each, to see who published them. Packages from private registries in `.npmrc` are left out. Off with package health |
| GitHub (api.github.com) | Nothing about your code: once a day, a request for the latest release of this app's repository, to tell you about a new version. Can be turned off in Settings |
| deps.dev | Names of direct dependencies and vulnerable packages (npm, PyPI, crates.io, Go, Maven, NuGet, RubyGems), at most once a week each, and their source repositories, for package health and release notes. Packages from private registries in `.npmrc` are left out. Can be turned off in Settings |
| GitHub | Names of the actions you pin with "Apply on a new branch". For monitored GitHub repositories: the account's repository list when you open the picker, the branch head at each check, and git fetches of those repositories, signed with your token |
| Package registries | Whatever your package manager sends when you apply a fix |
| Image registries | Names of the images you scan with Trivy, which also downloads its vulnerability database |
| endoflife.date | Nothing about your code. The ids of the tracked software it covers, such as `kubernetes` |
| OSV, for your software | Names and versions of the tracked software that OSV knows, such as `k8s.io/kubernetes` 1.28.3, once a day and when a version changes |
| NVD (National Vulnerability Database) | Only when "Look up software in the National Vulnerability Database" is on: the vendor, product and version of each tracked piece of software, as a CPE such as `cpe:2.3:a:1password:1password:8.10.30`, once a day and when a version changes. Nothing about your code |
| Vendor security feeds | Nothing about your code: the feed of each tracked product that has one, read like your other news sources |
| GitHub advisories, CISA | Nothing about your code |
| GitHub (codeload.github.com) | Only when Opengrep is installed and code scanning is on: a download of the opengrep-rules repository, at most once a week. Nothing about your code |
| Your news sources | Nothing about your code |
| Your own endpoints | Plain GET requests from this computer to the addresses you add: the address every 5 minutes, and once a day a few well-known paths on the same host and the source maps of its scripts. Redirects to other hosts are not followed. Nothing about your code |
| GitHub, for repository settings | Only when "Check the settings of your GitHub repositories" is on: the names of your projects' GitHub repositories, once a day, signed with your token |
| GitHub (api.github.com), as a connection test | Nothing about your code: an empty request, only when none of your endpoints answers, to tell an outage from this computer being offline |
| Status pages of the services you add | Nothing about your code: a request for the page itself when you add it, then for its public summary or monitor list, every 5 minutes |

Source code stays on your computer; for GitHub repositories it is downloaded to it, never sent anywhere. State is kept in `state.json` in the app's data directory, with Opengrep's results in `code-scans.json` and the lockfile history in `history.json` next to it (they are large and change rarely, so they are only written when they change), copies of GitHub repositories in `repos/` next to it, and the X and GitHub tokens in the system keychain. Set `SITUATION_BOARD_DATA` to run against another data directory.

## X

X can only be read through its [paid API](https://docs.x.com/x-api/getting-started/pricing), which bills every post returned. Save a bearer token under Sources. The app reads 10 posts when a source is added, then only newer ones.

## Code

The backend in `src-tauri/src/` is cut into feature modules the same way as the UI. [docs/backend.md](docs/backend.md) describes it.

- `features/projects`: lockfile parsers, the runtime/dev split, the folder walk and import tracing
- `features/packages`: OSV, EPSS, CISA and GitHub advisory clients, ranking, dismissals, the inventory, and CycloneDX and OpenVEX files
- `features/intel`: news feeds (RSS, Atom and X), grouping reports about the same event, and which news names your packages
- `features/risks`: the risks of a folder: workflows, install scripts and new versions, put together with the features below
- `features/infra`: unsafe settings in Dockerfiles, Compose, Kubernetes and Terraform files
- `features/endpoints`: your own web addresses: up or down, certificates, and what their setup gives away
- `features/paths`: attack paths, put together from the findings of the other features
- `features/secrets`, `features/containers`, `features/eol`: credentials in files and in the git history, container images (and Trivy), end of support
- `features/code`: code scanning, with the app's own rules and Opengrep
- `features/machine`: credentials, global tools, editor extensions, their marketplace listings and MCP servers of this computer
- `features/software`: the software you use: the catalog, finding it on this computer and in projects, its lookups at OSV and NVD, and its mentions in news and CISA's list
- `features/services`: the status pages of services you rely on
- `features/history`: versions the lockfiles held over the git history
- `features/health`, `features/releases`, `features/reach`: package health, release dates, and calls to the functions an advisory names
- `features/maintainers`: who published installed npm versions, and changes of maintainer or provenance
- `features/changes`: what is new or resolved since you last looked
- `features/fix`: fixes on a new branch
- `features/github`: GitHub sign-in, repository settings and the copies of monitored repositories
- `features/briefings`, `features/summary`, `src-tauri/apple/`: daily briefings, and the model that words their summary
- `features/board`: the snapshot the UI shows, threat levels over time and the weekly report
- `shared/`: the saved state, HTTP, tool runner, version comparison, triage, naming and text helpers
- `app/`: the engine (state, schedule, file watching, notifications), the command line check and the commands the window calls
- `src/`: React UI, cut into feature slices. [docs/frontend.md](docs/frontend.md) describes it; [AGENTS.md](AGENTS.md) lists the coding rules for people and agents

```sh
pnpm check                         # frontend: types, lint, format and tests
cd src-tauri
cargo test                         # offline tests
cargo test live -- --ignored       # needs network access
```
