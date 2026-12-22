# Backend

The Rust backend in `src-tauri/src/` scans folders, asks the vulnerability databases, ranks what it finds and keeps the state. The window only shows its snapshot and sends commands back. [AGENTS.md](../AGENTS.md) lists the rules; this page explains them.

## Layers

```
lib.rs            Declares the layers and registers the commands
app/              Puts the features together
  engine/         Owns the state and runs the checks, one job at a time
    mod.rs        Construction, saving, notifications, file watching
    checks.rs     The full check and the lookups after it
    news.rs       Reading sources, adding them, the X token
    services.rs   Watching status pages of services, every 5 minutes, beside the checks
    github.rs     Signing in, adding repositories, keeping mirrors current
    fixes.rs      Planning and running fixes
    briefings.rs  Writing and finding daily briefings
    updates.rs    Looking for a newer release of the app on GitHub and announcing it once
    folders.rs    Adding and removing folders, dismissals, settings, revealing files
  store.rs        The state files, the keychain, cleaning up after a cut-off run
  commands.rs     The Tauri commands: thin, they only hand over
features/<name>/  One part of the board, from reading files or services to what the board shows
shared/           What every layer uses: the saved model, HTTP, tools, versions, triage, names, paths, text
conventions.rs    Tests for the rules on this page
```

Dependencies point one way: `app` uses `features` and `shared`, `features` use `shared` and each other, and `shared` uses nothing else in the crate. This is what lets a feature be tested with plain values: it never needs the engine, a window or Tauri.

## Features

Each feature is a folder with a `mod.rs`. Its parts are private modules, and `mod.rs` exports what others may use with explicit `pub use` lists. The compiler then refuses any reach into a part, as the frontend's lint does for slice indexes.

| Feature | What it does | Uses |
| --- | --- | --- |
| `projects` | Lockfile parsers, the folder walk, import tracing | |
| `secrets` | Credentials in files | |
| `code` | The built-in code rules and Opengrep | |
| `eol` | Runtime and framework support dates | |
| `containers` | Images in Dockerfiles and Compose files, Trivy | eol |
| `releases` | Release dates from the registries | |
| `health` | Package health from deps.dev | releases |
| `maintainers` | Who published installed npm versions; new maintainers and lost provenance | releases |
| `reach` | Calls to the functions an advisory names | |
| `summary` | The local model that words a briefing | |
| `history` | Versions the lockfiles held over the git history | projects |
| `machine` | This computer: credentials, tools, extensions, MCP servers | secrets |
| `software` | Software you use: the catalog, detection on this computer and in project files, OSV and NVD lookups, news and CISA matching, its risks | packages, eol |
| `services` | Status pages of services you rely on: the catalog, reading a page's summary or an UptimeRobot page's monitors, when each is due | |
| `github` | Sign-in and mirrors of monitored repositories | projects, history |
| `packages` | Advisories, matching, ranking, dismissals, inventory, SBOM and VEX | projects, health |
| `risks` | Every risk of a folder, from the features that find them, and the workflow checks (unpinned actions, `pipeline.rs`) | projects, secrets, code, eol, containers, machine, history, health, software |
| `intel` | News sources, grouping, mentions of your packages and your software | packages, history, software |
| `changes` | What is new, worse or resolved since you last looked | packages |
| `fix` | Fixes on a new branch | packages, projects, risks |
| `briefings` | Daily briefings and trends | packages, changes, intel, summary |
| `posture` | Security posture: how long findings stay open (first seen and fixed, kept in `opened` and `closed`), the chance of exploitation, the supply chain in numbers, coverage | packages, changes |
| `board` | The snapshot, threat levels, the weekly report, the prompt for a coding agent | most of the above |

There are no cycles. When two features need the same thing, it moves to `shared/`: that is why `Risk` and `Place` live in `shared/findings.rs`, and name spelling in `shared/naming.rs`.

## The engine

The engine owns the state behind a mutex and saves it after every change, then emits `changed`. Saving turns the state into JSON under the lock and writes the files after releasing it; a second mutex keeps saves in order. Large parts that change rarely, Opengrep's results and the lockfile history, are `Part`s: they live in files of their own (`code-scans.json`, `history.json`), and any mutable access marks them, so a save writes them only after they changed. `store::load` moves them out of a `state.json` written by an earlier version. It decides nothing by itself. Each step of a check asks a feature what to do (`code::due`, `packages::stale`, `machine::listings_due`), does the network or disk work, and hands the answer back to a feature (`packages::apply_matches`, `intel::apply_fetched`, `changes::settle`). The decisions are therefore plain functions with tests. What stays in the engine is order, locking and I/O.

`Engine<R: Runtime = Wry>` is generic over the Tauri runtime. `Engine::new` loads the state and starts nothing; `Engine::start` adds the background loops and file watching. Tests build an engine on `tauri::test::mock_app()` with its state in a temporary folder, and call its methods directly. See `tests::engine()` in `app/engine/mod.rs`.

## Tests

- Every file with code has a `#[cfg(test)]` module next to the code. `conventions.rs` fails when one is missing; `UNTESTED` lists the exceptions with their reasons.
- Tests use no network. Those that need it are `#[ignore]` and run with `cargo test live -- --ignored`.
- Tests that touch files use `tempfile`, never the user's folders.
- Build state with `State { field, ..Default::default() }` and set only what the test is about.

## Adding a feature

1. Create `features/<name>/mod.rs` with a `//!` comment that says what it does. Split it into private parts when it grows.
2. Export what others use with `pub use` in `mod.rs`, and add `pub mod <name>;` to `features/mod.rs`.
3. Put decisions in functions over `State`, with tests. Add the network or disk step to the engine, and a command in `app/commands.rs` if the window needs one.
4. Register the command in `lib.rs`, and mirror it in `src/shared/api/types.ts` and `client.ts`.
5. List any new outbound request in README.md under "Services contacted".
6. Run `cargo test`, `cargo clippy --all-targets` and `pnpm check`.
