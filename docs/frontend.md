# Frontend

The window is a React 19 app written in strict TypeScript and built by Vite. Tauri hosts it, and everything it shows comes from the Rust backend in `src-tauri/`. The frontend ranks nothing and stores only one view preference: whether the daily summary is collapsed. It shows the snapshot the backend sends, and sends commands back.

The rules are in [AGENTS.md](../AGENTS.md). This document explains them. The backend has its own: [backend.md](backend.md).

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm tauri dev` | Runs the app with hot reload |
| `pnpm install:app` | Builds a release and installs it: into Applications on macOS, installers elsewhere |
| `pnpm dev` | Runs only the web part at `localhost:1420`. Backend calls fail there, so use it for layout work only |
| `pnpm test` | Runs the unit and component tests once |
| `pnpm test:watch` | Runs the tests again on every change |
| `pnpm test:coverage` | Writes a coverage report to `coverage/` |
| `pnpm typecheck` | Type-checks without building |
| `pnpm lint` | ESLint: type-aware rules, React hooks, accessibility, and the architecture rules below |
| `pnpm format` | Formats code and config with Prettier. Stylesheets and Markdown are left as written |
| `pnpm check` | Type check, lint, format check and tests, as CI would run them |

## Architecture

The code is cut by feature, not by kind of file. Everything about vulnerable packages lives in `features/packages`: its table, its sheet, its hooks and its ranking rules. A change to one part of the board then stays in one folder, and a folder can be read on its own.

```
src/
  main.tsx              Mounts the app and loads fonts and styles
  app/                  The window shell
    App.tsx             Providers, loading, the layout of the window, and which screen is shown
    components/         Rail, TopBar, ProjectSwitch, ScanMeta, LiveIndicator, StatusBar, ProblemBanner
    hooks/              Adding folders, drag and drop, shortcuts, the clock tick
    model/              The LIVE mark and source health
  features/             One slice per part of the board
    board/              The overview (status band, project cards and shared fixes; or threat gauge, exposure globe
                        or flat map, act now, intel volume; then threat over time and the weekly report), the board
                        (counters, top action, lists), a project's detail (dependency helix or paths, findings with their
                        chains, open findings over time), and which sheet is open
    packages/           Vulnerable packages: table, details with the upgrade risk, ranking and filters
    fix/                "Apply on a new branch" and the progress of a fix run
    posture/            Security posture: exposure time, chance of exploitation, supply chain and coverage, on the
                        overview and a project's detail
    risks/              Secrets, actions, pipeline, infrastructure, endpoints, repository settings, new releases, end of life, install scripts, past exposure, and what
                        was found on this computer: stored credentials, MCP servers, new editor extensions
    history/            The exposure history screen: was a package ever in a lockfile, and when
    containers/         Container images and their Trivy scans
    changes/            What changed since the board was marked as seen
    intel/              Advisories and news, merged, grouped and ranked for your code
    summary/            The daily summary on the board: the latest briefing, short
    briefings/          The briefings screen: one briefing a day, kept, browsed and searched
    projects/           Adding a project, and the settings page of one: general, checks, software, services, endpoints
    software/           Software of a project: tracking it from the catalog or by name, suggestions, connecting what has no
                        project yet, and the overview's panel
    endpoints/          Your own websites and APIs: the section in a project's settings, the overview's panel, and their sum for the status bar
    paths/              Possible attack paths, on the overview and a project's detail
    services/           Status pages of services: the sections in Settings and in a project's settings, the overview's panel, and their sum for the status bar
    settings/           The settings screen, for what applies to all projects: checks and alerts, sources, services, GitHub sign-in,
                        appearance
    onboarding/         First run, before any folder is added
  shared/
    api/                The boundary to the backend: commands, events, window access, the live snapshot
    ui/                 The design system
    lib/                Helpers several slices use: formatting, severity, folders, links, urgency, triage
  styles/               global.css (tokens and base), features.css, components.css
  test/                 Test setup, Tauri mocks, fixtures, render helpers, convention checks
```

Each slice has the same shape:

```
features/packages/
  index.ts              The public API: what other slices may use
  components/           PackageSheet.tsx, PackageTableRow.tsx, … each with its .test.tsx
  hooks/                (when the slice has hooks)
  model/                packages.ts: pure functions and types, with packages.test.ts
```

### Dependencies

```
            app
             │
          features ──▶ other features, through their index only
             │
    shared/ui ─▶ shared/lib
        │           ▲
        └─▶ shared/api
```

- `shared` knows nothing about features, so the design system and the helpers can be used anywhere and tested alone.
- A slice uses another one only through its `index.ts`. The board, for example, shows `VulnerabilityList` and `PackageSheet` from `@/features/packages`. A slice can then rearrange its inside freely, as long as its index stays the same.
- Slices must not depend on each other in a cycle. The board depends on most slices; packages depends on fix; intel depends on packages for its fix commands.
- Inside a slice, imports are relative. Everything else uses the `@/` alias for `src/`, which is set in `tsconfig.json` and read by Vite.

`pnpm lint` enforces the import rules: one block per slice in `eslint.config.js`, generated from the folders. `src/test/conventions.test.ts` checks the rest:

- every module with a function has a test;
- every slice has an index;
- component files are named after their component;
- slices don't depend on each other in a cycle.

## Data flow

```
Rust backend ──snapshot──▶ useLiveSnapshot ──▶ SnapshotProvider ──▶ useSnapshot() in any component
     ▲                          ▲
     │                     "changed" event
     └──────── api.* commands ◀─────── components (through useAction)
```

1. `useLiveSnapshot` subscribes to the `changed` and `progress` events, then loads the snapshot. Subscribing first means no change can slip in between.
2. `App` puts the snapshot in `SnapshotProvider`. Components read it with `useSnapshot()` instead of passing it down through props.
3. A component that changes something calls `api.*`. It does not update local state. The backend saves the change and emits `changed`, and the new snapshot flows down the same way. There is one source of truth and no optimistic updates to undo.
4. Fix runs report progress through the `fix` event. `useFixRun` follows one run.

Derived data is computed in hooks next to the view that needs it. `useBoardView` filters the snapshot to the chosen project, ranks the intel stream and works out the threat level. The functions it calls live in the slices' `model/` folders and are tested on their own.

## The API boundary

`src/shared/api` is the only folder that may import `@tauri-apps/*`. Everything is imported from its index, `@/shared/api`.

- `client.ts`: `api`, one typed function per Tauri command. `client.test.ts` checks every command against `generate_handler!` in `src-tauri/src/lib.rs`, so a renamed command fails a test instead of failing at runtime.
- `events.ts`: typed listeners for `changed`, `progress` and `fix`.
- `system.ts`: opening links, picking folders, dropping folders on the window, dragging the window.
- `types.ts`: the shapes the backend sends. They mirror the `serde` structs in Rust. When a Rust struct changes, change it here too.
- `useLiveSnapshot`, `SnapshotProvider`, `useSnapshot`: the live board.
- `demo.ts`, `demoData.ts`: demo mode, for screenshots. While it is on (`setDemo`, kept in local storage), `client.ts` answers every reading command from `demoData.ts`, refuses every change with `DEMO_REFUSAL` (a refresh and marking the board seen just do nothing), and `useLiveSnapshot` reloads and hides the backend's progress. The backend knows nothing of it. When a reading command is added, answer it in `demoInvoke` too, or demo mode refuses it.

So a component never sees a command name or an event string. In tests, `src/test/setup.ts` mocks the Tauri modules once for every test.

## Errors

Every command rejects with the backend's message as a string. Wrap calls in `useAction()` from `@/shared/ui`. It shows the message as an error toast with `role="alert"`, so no failure is silent:

```tsx
const run = useAction();
<button onClick={() => run(api.markSeen())}>Mark as seen</button>;
```

Where the error belongs next to a field, as when adding a source, catch it and show it there with `errorText()` from `@/shared/lib/format`.

## Compound components

UI with parts is built as compound components. The parent owns the state and the ids, and the parts read them from a context, so the caller composes exactly the markup it needs without a prop for every slot:

```tsx
<Tabs value={tab} onChange={setTab}>
  <Panel className="exposure">
    <Panel.Header>
      <Panel.Title>Exposure</Panel.Title>
      <Tabs.List label="Kind of finding">
        <Tabs.Tab value="packages">Vulnerabilities {count}</Tabs.Tab>
        <Tabs.Tab value="risks">Other risks {risks}</Tabs.Tab>
      </Tabs.List>
    </Panel.Header>
    <Tabs.Panel className="tab-panel">{tab === "packages" ? <VulnerabilityList … /> : <RiskList … />}</Tabs.Panel>
  </Panel>
</Tabs>
```

The parts handle what is easy to get wrong:

- `Panel.Title` names its panel.
- `Tabs.Panel` is labelled by the selected tab, and each tab points at the panel.
- `Sheet.Title` names its sheet.
- Arrow keys move between tabs and menu items.

A part used outside its parent throws an error that says so.

| Component | Parts | Use it for |
| --- | --- | --- |
| `Sheet` | `Header`, `Title`, `Body`, `Section`, `Footer`, `Actions`, `Close` | Details that slide in from the right. A native `<dialog>`: focus stays inside, and Esc, × or the backdrop close it |
| `Dialog` | `Header`, `Title`, `Actions`, `Close` | Other modal dialogs. A button in `Actions` closes the dialog and passes its `value` to `onClose` |
| `Confirm` | | Asking before something that can't be undone. Cancel gets the focus |
| `Panel` | `Header` (with `sub`), `Title`, `Body` | The bordered sections of the board |
| `Tabs` | `List`, `Tab`, `Panel` | Switching what is shown below (ARIA tabs: one tab stop, arrow keys, Home, End) |
| `ToggleGroup` | `Item` | Pressed buttons that filter the same content |
| `Table` | `Head`, `Column`, `Body`, `Row`, `RowHeader`, `Cell` | Data tables. `Row` with `onOpen` opens details on click, Enter or Space, and leaves controls inside the row alone |
| `Menu` | `Trigger`, `List`, `Item`, `Separator` | A button with a list of actions. Esc or a press outside closes it. From the keyboard it opens on the first item, and arrows move |
| `EmptyState` | `Title`, `Text` | What a list shows when it is empty; `allClear` adds a check |

Single-part components:

- `DismissSelect`: dismiss a finding with a reason, then a date to look at it again. The reasons come from the slice; `decision()` in `shared/lib/triage.ts` turns the chosen one into what `api.dismiss` sends.
- `FileLinks`: `path:line` links that show the file in Finder or Explorer.
- `CommandBox`: a shell command with a Copy button.
- `ExternalLink`: opens in the browser.
- `SeverityChip`, `Badge`, `NewBadge`, `StatusDot`, `Icon`: small pieces of the visual language.

`ToastProvider` with `useToast`, `useCopy` and `useAction` shows short messages.

To build a new compound component:

1. Write the root and each part as plain function components in one file.
2. Share state through a context that the file does not export.
3. Make each part throw when there is no parent.
4. Export `Object.assign(Root, { Part })`, and give the root's TSDoc an example.

The lint rule for Fast Refresh knows this pattern, through `extraHOCs: ["assign"]`.

## Conventions

- **Components** are named function exports, one per file, named like the file. Props are an exported `interface` when other files use them. Every export has a TSDoc comment that says what it is for, not how it works.
- **Hooks** start with `use` and live in the slice's `hooks/` folder. A file that exports components exports nothing else, so Fast Refresh keeps working.
- **State** stays as low as it can. The board owns which sheet is open and the severity filter. `ExposurePanel` owns its tab and search. Nothing else is global. Preferences that survive a restart are kept in `localStorage`: whether the daily summary is collapsed (`useStoredToggle`), the overview's mode and the map's layout (`useStoredChoice`), and the theme and mode (`shared/ui/theme.ts`).
- **Text** is sentence case and says what happens, as in "Apply on a new branch". Counts use `plural()`. Times use `ago()` and `short()`, which take the backend's Unix seconds.
- **Accessibility**: use real elements first (`button`, `dialog`, `table`). Every control has an accessible name, and icon-only buttons have an `aria-label`. The `jsx-a11y` lint rules catch most mistakes.
- **No inline styles.** Add a class to `styles/components.css` instead.

## Adding a feature

1. If the backend needs to do something new, add the command to `shared/api/client.ts` and its types to `shared/api/types.ts`.
2. Make a slice: `features/<name>/` with `components/`, `model/` (and `hooks/` if needed) and an `index.ts` that exports what others use.
3. Put the logic that does not need React in `model/` as plain functions.
4. Build the UI from `@/shared/ui`. Read the board with `useSnapshot()` and call the backend through `useAction()`.
5. If the feature opens details, add a case to `SheetTarget` in `shared/lib/links.ts` and render it in `features/board/components/BoardSheet.tsx`. Opening and closing then work like every other sheet, including links from the daily summary.
6. Add a test next to every new file, then run `pnpm check`.

## Testing

Tests run in Vitest with jsdom and Testing Library, in the `vmThreads` pool: each worker sets up jsdom once and runs every file in a fresh VM context, which keeps files apart at a fraction of the cost of a new environment per file. Tests sit next to the code they test (`Foo.tsx` and `Foo.test.tsx`). There is one test file per module, and the conventions test fails when one is missing.

- **Model and lib functions** are tested with plain inputs and outputs.
- **Hooks** are tested with `renderHook`.
- **Components** are tested the way a person uses them:
  - Find elements by role and name, act with `userEvent`, and check what is on screen or which `api` function was called.
  - The design system also checks the classes and attributes that are its contract, such as `data-level` on a chip.
- `renderWithBoard(ui, { snapshot })` from `test/render.tsx` wraps the component in the toast and snapshot providers, freezes the clock at `NOW`, and returns `user` and `rerenderWith(snapshot)`.
- `test/fixtures.ts` has a factory for every backend type, such as `makePackage({ tier: "act" })`, with realistic defaults. Override only what the test is about.
- Mock commands with `vi.spyOn(api, "startFix").mockResolvedValue("run-1")`. For the whole app, `invokeMock` in `test/tauri.ts` answers every command, and `emit("changed")` fires a backend event.
- jsdom has no `<dialog>`, so `test/setup.ts` adds one that behaves like the browser's: it opens, focuses the first control, closes on `method="dialog"` forms and fires `close`.

`app/App.test.tsx` covers the window end to end: first run, live reload, progress, switching screens, the project menu (absent on the overview), shortcuts, drag and drop, and cleaning up listeners. `features/board/components/Overview.test.tsx`, `Board.test.tsx`, `ProjectPage.test.tsx` and `features/history/components/HistoryView.test.tsx` and `features/briefings/components/BriefingsPage.test.tsx` do the same for the other screens.

## Styling

The look is defined in [DESIGN_SPEC.md](../DESIGN_SPEC.md). Its tokens (colors, type, spacing) are CSS custom properties at the top of `styles/global.css`.

- `global.css`: tokens, layout and the base components
- `features.css`: risks, containers, fixes, changes, the daily summary, and the v2 shell: rail, overview grid, threat gauge, exposure globe and its flat layout, intel volume and the motion classes (`.arrive`, `.breathe`)
- `components.css`: small variants, such as `.panel-body.padded`, and `.tab-panel` for a tab panel that keeps the panel's layout

Use the tokens, as in `var(--crit-text)`, not new hex values. The window comes in several colour themes, each dark or light (`THEMES` and `MODES` in `shared/ui/theme.ts`, chosen in Settings › Appearance or with the title bar's sun or moon, and kept in `localStorage`). Before the first paint `main.tsx` calls `startAppearance()`, which sets `data-theme` and `data-mode` on `<html>` and follows the system while the mode is "system". Light mode has a block per theme (`[data-mode="light"][data-theme=…]`) and one for the mode tokens that assume a dark window: `--raised`, `--hover`, `--sheen`, `--sunken`, `--scrim`, `--shadow`, the link, `--ai` and the severity colours. Use those instead of a white or black `rgba()`. Each theme block in `global.css` sets only base colours (`--bg`, `--chrome`, `--panel-solid`, `--menu`, `--tint`, the text colours and the accent); lines, washes and glows are worked out from them with `color-mix()`, so a tint written as `rgba()` would stay teal in every theme. Severity colours are the same in all themes. Canvases read the colours once when they start drawing and start again when `useTheme()` or `useShownMode()` changes. Motion uses the `--t-*` durations and `--ease-*` curves, and stops when the system asks for reduced motion: CSS through the media query in `global.css`, script through `useReducedMotion()` from `@/shared/ui` (which `CountUp` uses). Fonts are bundled through `@fontsource`, so the app never loads anything from the network.
