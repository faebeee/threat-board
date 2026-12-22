# AGENTS.md

Rules for anyone changing this repository, people and coding agents alike. They are binding: follow them without being asked, and keep this file up to date when a rule changes. [docs/frontend.md](docs/frontend.md) explains the reasons behind them; [DESIGN_SPEC.md](DESIGN_SPEC.md) defines the look.

## The project

Situation Board is a Tauri 2 desktop app. It watches local project folders, matches their lockfiles against published vulnerabilities, and ranks security news by how much it concerns that code. Everything stays on the user's computer.

- `src-tauri/`: Rust backend. It scans, ranks and stores; it is the single source of truth.
- `src/`: React 19 + TypeScript (strict) frontend, built by Vite. It shows the backend's snapshot and sends commands back. It ranks and stores nothing.

## Commands

| Command | When |
| --- | --- |
| `pnpm install` | After pulling changes to `package.json` |
| `pnpm tauri dev` | Run the app |
| `pnpm install:app` | Build a release and install it on this computer (`scripts/install-app.mjs`) |
| `pnpm check` | **Before you say you are done**: type check, lint, format check and all tests |
| `pnpm test:watch` | While working on the frontend |
| `pnpm format` | Format code and config |
| `cd src-tauri && cargo test` | After changing Rust; includes the layout checks in `conventions.rs` |

Work is done when `pnpm check` passes (and `cargo test` when Rust changed), with no new lint warnings, and docs match the change. CI (`.github/workflows/ci.yml`) runs the same checks, plus `cargo fmt --check` and `cargo clippy -- -D warnings`, on every push and pull request. CI only tests: it builds no app and publishes nothing, because people build the app from a clone (README.md "Run it"). Don't add a workflow that builds or releases the app.

## Frontend architecture

```
src/
  app/                The window shell: providers, title bar, status bar, shortcuts. Only main.tsx imports it
  features/<name>/    One vertical slice per part of the board
    index.ts          The slice's public API. Nothing else of the slice may be imported from outside it
    components/       React components of the slice
    hooks/            Hooks of the slice
    model/            Pure logic and types of the slice: no React, no I/O
  shared/
    api/              The only code that talks to Tauri. Import it as @/shared/api
    ui/               The design system. Import it as @/shared/ui
    lib/              Pure helpers used by several slices. Import each module, as @/shared/lib/format
  styles/             Global CSS
  test/               Test setup, Tauri mocks, fixtures, render helpers
```

Dependency rules, enforced by `pnpm lint`:

1. `shared` never imports from `features` or `app`. `features` never import from `app`.
2. A slice imports another slice only through its index: `@/features/packages`, never `@/features/packages/model/packages`.
3. Inside a slice, use relative imports (`./`, `../model/x`). Anything else uses the `@/` alias; never climb two folders up with `../../`.
4. Only `src/shared/api` imports `@tauri-apps/*`.
5. No cycles between slices. If two slices need the same thing, move it to `shared/`.

Where code goes:

- Logic that one slice uses goes in that slice's `model/`. Logic that several slices use goes in `shared/lib/`.
- A UI pattern that two slices need goes in `shared/ui/`. It must not know about the board's data types.
- Export from a slice's `index.ts` only what other slices use.

## Components

- Function components with named exports; no default exports, no classes.
- One component per `.tsx` file, named after the file. A file that exports components exports nothing else (Fast Refresh).
- Props are a TypeScript `interface`, exported when other files use them. Every exported component, hook and function has a TSDoc comment saying what it is for.
- **Compound components** for UI with parts: `Sheet`, `Dialog`, `Panel`, `Tabs`, `ToggleGroup`, `Table`, `Menu`, `EmptyState`. Compose with their parts (`<Sheet.Header>`, `<Tabs.Tab>`) instead of adding props for every slot. To build a new one:
  - Write the root and each part as a plain function component in one file.
  - Share state between them through a context that is not exported.
  - Make each part throw a clear error when it is used outside its root: `"<Tabs.Tab> must be inside <Tabs>"`.
  - Export `Object.assign(Root, { Part })`.
  - Put a usage example in the root's TSDoc.
- Read the board with `useSnapshot()`. Do not pass the snapshot down through props.
- Call the backend through `api.*` inside `useAction()` from `@/shared/ui`, so a failure is shown as a toast. Never leave a rejected promise unhandled. Do not update local state optimistically: the backend emits `changed` and the new snapshot flows down.
- Keep state as low as possible. Derived data is computed during render, or with `useMemo` in a hook when it is expensive.
- No inline styles. Use classes and the CSS custom properties from `styles/global.css`; add variants to `styles/components.css`. No new hex colors: a colour is a token, and a token that differs between themes is set in every theme block at the top of `global.css`. For a tint of a token use `color-mix(in srgb, var(--accent) 20%, transparent)`, never an `rgba()` of its value, so it follows the theme. Every theme has a light mode too: no white or black `rgba()` for highlights, wells or shadows; use `--raised`, `--hover`, `--sheen`, `--sunken` and `--shadow`.
- Accessibility:
  - Use real elements (`button`, `dialog`, `table`, `a`).
  - Every control has an accessible name, and icon-only buttons have an `aria-label`.
  - Everything works from the keyboard.
  - `jsx-a11y` must pass without disabling rules, unless the line explains why.
- Copy follows DESIGN_SPEC.md §15:
  - Sentence case.
  - Buttons say what happens ("Apply on a new branch").
  - Errors say what went wrong and what to do.
  - Counts use `plural()`, and times use `ago()` and `short()`.

## TypeScript

- `strict` is on; do not weaken `tsconfig.json`. No `any`; use `unknown` and narrow it.
- `import type` for types (lint fixes this).
- The types in `src/shared/api/types.ts` mirror the Rust `serde` structs. When a Rust struct or command changes, change `types.ts` and `client.ts` in the same change; `client.test.ts` fails when a command is not registered in `src-tauri/src/lib.rs`.

## Tests

- Vitest + Testing Library + jsdom. A test sits next to the file it tests: `Foo.tsx` → `Foo.test.tsx`, `foo.ts` → `foo.test.ts`.
- **Every module that exports a function has its own test file.** That covers components, hooks and logic. `src/test/conventions.test.ts` enforces it, together with the feature index and file naming rules.
- Test behaviour the way a person uses it:
  - Find elements by role and accessible name, act with `userEvent`, and check what is on screen or which `api` call was made.
  - Don't assert on internal state.
  - Assert on class names only when the class is the component's contract, as in the design system.
  - No snapshot tests.
- Use the helpers in `src/test/`:
  - `renderWithBoard(ui, { snapshot })` renders inside the providers and freezes the clock at `NOW`.
  - The factories in `fixtures.ts`, such as `makePackage({ tier: "act" })`, take overrides: override only what the test is about.
  - Mock commands with `vi.spyOn(api, "fixPlan")`, or fire backend events with `emit("changed")`.
- Tests must be deterministic: no real timers, network or randomness. When a test waits for an effect, wait for its result (`findBy…`, `waitFor`), not for time.
- Hooks are tested with `renderHook`. Model functions are tested with plain inputs and outputs, including edge cases.

## Documentation

- TSDoc on every export: one or two sentences on purpose and behaviour, not on implementation.
- When the architecture, a convention or a script changes, update this file and docs/frontend.md or docs/backend.md in the same change.
- User-visible behaviour (what is read, what is sent where, how findings are ranked) is documented in README.md.

## Backend (Rust)

The backend is cut the same way as the frontend. [docs/backend.md](docs/backend.md) explains it.

```
src-tauri/src/
  lib.rs              Declares the layers, registers plugins and commands (generate_handler!)
  app/                The engine (owns the state, runs checks in order), storage, and the Tauri commands
  features/<name>/    One vertical slice per part of the board
    mod.rs            The slice's public API: private `mod` parts and explicit `pub use` lists
  shared/             The saved model, HTTP, tool runner and helpers that several features use
  conventions.rs      Tests that enforce the rules below
```

Rules, enforced by `cargo test` (`src-tauri/src/conventions.rs`):

1. `shared` never uses `features` or `app`. Features never use `app`.
2. A feature's parts are private (`mod`, not `pub mod`); other code uses what its `mod.rs` exports.
3. No cycles between features. If two features need the same thing, move it to `shared/`.
4. Every file starts with a `//!` comment saying what it is for, and every `pub` item has a `///` comment.
5. Every file with code has a `#[cfg(test)]` module. Exceptions are listed in `UNTESTED` with the reason.

Where code goes:

- Decisions go in a feature as plain functions over `State`, so they can be tested without Tauri: what is due, how answers are merged, what to notify about. The engine only puts their steps in order, does the I/O and saves.
- Commands in `app/commands.rs` stay thin: they read their arguments and call the engine or a feature.
- The engine is generic over the Tauri runtime. Tests build it with `tauri::test::mock_app()` (see `app/engine/mod.rs`); `Engine::new` starts no background work.
- Commands are registered in `src-tauri/src/lib.rs` (`generate_handler!`) and called from `src/shared/api/client.ts`.
- Format Rust with `cargo fmt`; `src-tauri/rustfmt.toml` keeps the long-line style.
- `cargo test` and `cargo clippy --all-targets` must pass without warnings. Tests that need the network are marked `#[ignore]` and run with `cargo test live -- --ignored`.
- Source code never leaves the computer. A new outbound request must be listed in README.md under "Services contacted".
