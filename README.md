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
| OSV | Names and versions of all installed packages, including private ones in your lockfiles |
| FIRST (EPSS) | CVE ids found in your folders |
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
- `src-tauri/src/engine.rs`: state, schedule, file watching, notifications
- `src/`: React UI

```sh
cd src-tauri
cargo test                         # offline tests
cargo test live -- --ignored       # needs network access
```
