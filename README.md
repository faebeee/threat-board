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
| OSV | Names and versions of all installed packages and GitHub Actions, including private ones |
| FIRST (EPSS) | CVE ids found in your folders |
| npm, PyPI, crates.io | Name and version of each installed package, once, to find its release date. Packages from private registries in `.npmrc` are left out. Can be turned off in Settings |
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
