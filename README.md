# Situation Board

A desktop app that tells you which published vulnerabilities reach your code, and keeps the security news next to it.

## Run it

```sh
pnpm install
pnpm tauri dev      # development
pnpm tauri build    # installable app
```

Needs Node, pnpm and Rust.

## How findings are ranked

Every installed version found in a lockfile is checked against [OSV](https://osv.dev). Each match is then placed by how close it is to your code:

| Group | Rule |
| --- | --- |
| Act now | Malicious package, or a runtime dependency that CISA lists as exploited, or one you use directly that is rated critical or has at least a 50% EPSS score |
| In your code | Runtime dependency you declare or import |
| Indirect | Runtime dependency that only another package needs |
| Development only | Reachable only through dev dependencies, or a maintenance notice |

"Imported" means that an import statement was found. It does not prove that the vulnerable function is called, and a missing import does not prove that a package is unused.

## Other risks

| Risk | How it is found |
| --- | --- |
| Leaked secrets | Known key formats in files git does not ignore. Checked on your computer; only a short, masked prefix is kept. Git history is not searched |
| Workflows | GitHub Actions that follow a branch or tag instead of a commit. Known vulnerabilities in actions are listed with the packages |
| New releases | Installed versions published in the last 7 days, because most malicious releases are found within days |
| End of life | Node.js, Python, Debian, Django and others that no longer get security fixes, from [endoflife.date](https://endoflife.date) |
| Install scripts | npm packages that run a script when they are installed |
| Containers | Images in Dockerfiles and compose files. System packages are checked when [Trivy](https://trivy.dev) is installed |
| MCP servers | Servers in `.mcp.json`, `.cursor/mcp.json` and `.vscode/mcp.json` that are fetched without a pinned version (`npx pkg`, `uvx pkg`, a Docker tag), or reached over plain `http://` |
| Past exposure | A version that GitHub lists as malicious and that a lockfile held earlier in the git history, even if it is gone now |

## Exposure history

When a package turns out to be malicious, the question is whether a project ever had it, not only whether it has it now. The app reads the last 400 changes of each lockfile from the git history of the checked-out branch (first parent), plus uncommitted changes, and records when each version arrived and left. Only the local repository is read.

- The Exposure history screen (⌘3) answers "was `pkg` 1.2.3 or `>= 1.0, < 1.4.2` in any lockfile between these dates?", with whether the lockfile marked it as running an install script (npm lockfiles only).
- Every check compares the history with GitHub's list of malicious packages. A match that is no longer installed is shown under Other risks as Past exposure and notifies like other urgent findings.

Times are commit times, not install times. Other branches and installs that were never committed are not seen.

## This computer

Attacks on developers go after the machine more than the project: they steal registry and cloud tokens and spread through editor extensions. With "Check this computer" on (Settings, Checks), every check also reads:

| What | Where |
| --- | --- |
| Credentials kept in plain files | `~/.npmrc`, `~/.pypirc`, `~/.aws/credentials`, `~/.git-credentials`, `~/.netrc`, `~/.config/gh/hosts.yml`, `~/.docker/config.json`, `~/.kube/config`, Google Cloud application credentials, and SSH keys without a passphrase. Only the kind, file and line are kept, never the value |
| Global tools | npm global packages, pipx and uv tools, `cargo install` crates. Checked against OSV and ranked like a project's packages, under "This computer" |
| Editor extensions | VS Code, Cursor, Windsurf and VSCodium extensions that arrived in the last 7 days |
| MCP servers | Claude, Claude Code, Cursor, Windsurf, VS Code and Gemini settings: unpinned servers, plain `http://`, and keys written into the settings. Servers pinned to an npm or PyPI version are checked against OSV |

Homebrew, Go binaries and extensions from the marketplaces have no vulnerability data in OSV and are not checked.

## Triage

Dismissing a finding asks for a reason and a date to look at it again (30 days to a year, or never). The app also records what was true at that moment: whether your code imported the package, whether CISA listed it as exploited, and its EPSS score. The finding opens again, with the reason shown, when:

- the review date passes,
- CISA adds it to the exploited list,
- your code starts importing the package, or
- its EPSS score rises by 10 points or more.

Dismissals saved by earlier versions keep their reason and only end when restored.

Each project can be exported from Settings, Projects:

- **CycloneDX 1.5 SBOM** with every installed package as a component, and every vulnerability with its analysis (for example `not_affected` / `code_not_reachable` for "Our code doesn't reach it", `in_triage` for open ones).
- **OpenVEX** with one statement per finding: `not_affected` with a justification, or `affected` with what is planned ("Update to 4.17.21 or later", "Risk accepted: …").

The files are written only where you save them.

## Applying a fix

The details of a finding show the command. "Apply on a new branch" runs it in a temporary git worktree, checks in the lockfile that the vulnerable version is gone, and commits to `situation-board/<name>`. Your files and current branch are not touched, nothing is pushed, and git hooks and package install scripts do not run. Running your tests is optional. They run your project's code as usual.

## Daily summary

Written once a day by Apple Intelligence or a local [Ollama](https://ollama.com) model. The app picks the facts and the model only words them. Sentences with versions or CVE ids that are not in the facts are replaced by the app's own wording. Ollama is only contacted at `127.0.0.1:11434`, and its cloud models are refused. If no local model is available, no summary is written.

Apple Intelligence needs macOS 26 and is reached through a small Swift helper, which `build.rs` compiles with the Xcode command line tools.

## What is read

| Ecosystem | Lockfiles | Import tracing |
| --- | --- | --- |
| npm | `package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lock` | yes |
| Rust | `Cargo.lock` | yes |
| Python | `uv.lock`, `poetry.lock`, `pdm.lock`, `Pipfile.lock`, `requirements*.txt` (only `==` pins) | yes |
| Go | `go.mod` | yes |
| Ruby, PHP, Gradle, NuGet | `Gemfile.lock`, `composer.lock`, `gradle.lockfile`, `packages.lock.json` | no |

Manifests without a supported lockfile, such as `pom.xml`, are listed as gaps in coverage. Files ignored by git and folders such as `node_modules`, `vendor`, `dist` and `target` are skipped.

A changed lockfile triggers a new scan. Everything is checked again on the interval set in Sources. On macOS, closing the window keeps the app monitoring; quit it to stop.

## Services contacted

| Service | What it receives |
| --- | --- |
| OSV | Names and versions of all installed packages and GitHub Actions, including private ones, and of the global tools and pinned MCP servers on this computer when that check is on |
| FIRST (EPSS) | CVE ids found in your folders |
| npm, PyPI, crates.io | Name and version of each installed package and global tool, once, to find its release date. Packages from private registries in `.npmrc` are left out. Can be turned off in Settings |
| GitHub | Names of the actions you pin with "Apply on a new branch" |
| Package registries | Whatever your package manager sends when you apply a fix |
| Image registries | Names of the images you scan with Trivy, which also downloads its vulnerability database |
| endoflife.date | Nothing about your code |
| GitHub advisories, CISA | Nothing about your code |
| Your news sources | Nothing about your code |

Source code stays on your computer. State is kept in `state.json` in the app's data directory, and the X token in the system keychain. Set `SITUATION_BOARD_DATA` to run against another data directory.

## X

X can only be read through its [paid API](https://docs.x.com/x-api/getting-started/pricing), which bills every post returned. Save a bearer token under Sources. The app reads 10 posts when a source is added, then only newer ones.

## Code

- `src-tauri/src/lockfiles.rs`: lockfile parsers and the runtime/dev split
- `src-tauri/src/scan.rs`: folder walk and import tracing
- `src-tauri/src/intel.rs`: OSV, EPSS, CISA and GitHub clients
- `src-tauri/src/feeds.rs`: RSS, Atom and X
- `src-tauri/src/board.rs`: ranking
- `src-tauri/src/threats.rs`: secrets, workflows, images, end of life and install scripts
- `src-tauri/src/releases.rs`: release dates
- `src-tauri/src/images.rs`: Trivy
- `src-tauri/src/fix.rs`: fixes on a new branch
- `src-tauri/src/changes.rs`: what is new or resolved since you last looked
- `src-tauri/src/history.rs`: versions the lockfiles held over the git history
- `src-tauri/src/machine.rs`: credentials, global tools, editor extensions and MCP servers of this computer
- `src-tauri/src/triage.rs`: when a dismissal stops holding
- `src-tauri/src/export.rs`: CycloneDX and OpenVEX files
- `src-tauri/src/group.rs`: groups reports about the same event
- `src-tauri/src/summary.rs`, `src-tauri/apple/`: daily summary
- `src-tauri/src/engine.rs`: state, schedule, file watching, notifications
- `src/`: React UI, cut into feature slices. [docs/frontend.md](docs/frontend.md) describes it; [AGENTS.md](AGENTS.md) lists the coding rules for people and agents

```sh
pnpm check                         # frontend: types, lint, format and tests
cd src-tauri
cargo test                         # offline tests
cargo test live -- --ignored       # needs network access
```
