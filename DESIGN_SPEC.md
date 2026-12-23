# Threat Board — design spec

Native desktop app (Tauri 2). One window that answers two questions at a glance:

1. **What in my project is vulnerable right now, and what's the fix?** (Exposure)
2. **What is the security world saying, and does any of it touch me?** (Live intel)

Visual reference: the design canvas "Situation board design" (5 artboards). All data shown there is sample data.

| Artboard | What it defines |
|---|---|
| Board — split view (`Main`) | The main window, populated state |
| First run (`FirstRun`) | Main window before a project is linked |
| Report detail (`ReportDetail`) | Slide-over sheet opened from an intel card or a table row |
| Project setup (`ProjectSetup`) | Modal sheet: folder, manifests, technologies & providers |
| Sources & triage (`Sources`) | Settings window, "Sources & triage" tab |

---

## 1. Look & principles

- **Ops console, dark only.** Built to sit on a second monitor all day. Calm by default; colour is spent only on severity and on "this is about you".
- **Relevance beats volume.** Anything not about the project is dimmed (72 % opacity) and sinks. The default stream filter is *Relevant*.
- **Every alert carries its fix.** A row or card never shows a problem without the installed → fixed version or a next step.
- **Explain the score.** Urgency is a number with visible reasons (detail sheet), never a black box.
- No emoji, no gradients, no left-border accent cards. Icons are 1.5–2 px stroke line icons (Lucide set matches the mock).

## 2. Design tokens

Use these as CSS custom properties in the webview.

### Colour

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0A0D12` | Window background |
| `--chrome` | `#0D1117` | Title bar, status bar, sheet footers |
| `--panel` | `#10151C` | Panels, sheets |
| `--raised` | `#151B24` | Cards, secondary buttons, inputs on panel |
| `--hover` | `#1A212B` | Hover / selected nav, inner row lines |
| `--line` | `#212A36` | Panel borders, dividers |
| `--line-strong` | `#2A3442` | Input borders, sheet edge |
| `--text` | `#E7ECF2` | Primary text |
| `--text-2` | `#B7C2D0` | Body copy on cards, labels |
| `--muted` | `#93A0B1` | Meta text, timestamps (≥ 4.5:1 on `--panel`; don't go darker for text) |
| `--accent` | `#3EE6B0` | Live state, primary buttons (text `#04140E`), fix versions, focus ring |
| `--link` | `#7AB8FF` | Links |
| `--ai` | `#C9BBFF` | AI assessment label only |

Severity / urgency scale (each has a solid, a text-on-dark tint, and a 14–16 % alpha background):

| Level | Solid | Text on dark | Chip background |
|---|---|---|---|
| Critical / ACT NOW | `#FF5C5C` | `#FF8A8A` | `rgba(255,92,92,.16)` |
| High / TODAY | `#FF9A3D` | `#FFB577` | `rgba(255,154,61,.16)` |
| Medium / THIS WEEK | `#F2CC47` | `#F2CC47` | `rgba(242,204,71,.14)` |
| Low | `#7AB8FF` | `#9CCBFF` | `rgba(122,184,255,.14)` |
| FYI / unknown | outline `#3A4656` | `#93A0B1` | transparent |

The four levels also differ in lightness, so they stay distinct for colour-blind users; the text label (CRIT / HIGH / MED / LOW) is always present.

### Type

- UI: **Inter** 400/500/600/700. Base 14 px, table 13 px, meta 11–12 px.
- Headings & big numbers: **Space Grotesk** 600/700 (panel titles 17 px, sheet titles 20–22 px, KPI numbers 30 px, threat level 28 px).
- Code, package names, versions, CVE ids, paths: **JetBrains Mono** 400–600.
- Section labels: 11 px, uppercase, letter-spacing .08–.1em, `--muted`.
- Bundle the fonts with the app (no Google Fonts fetch at runtime).

### Space, radius, elevation

- 4 px grid. Window gutter 16 px; panel header padding 14×16; card padding 12×14; sheet padding 20–24.
- Radius: 5–6 px chips, 8 px buttons/inputs, 10 px cards, 12 px panels, 14 px modal sheets, 999 px filter pills.
- Only sheets cast a shadow (`-24px 0 48px rgba(0,0,0,.5)` for the slide-over).

## 3. Window & Tauri specifics

- `tauri.conf.json` window: `titleBarStyle: "Overlay"`, `hiddenTitle: true`, default 1440×900, **min 1100×700**. Leave an 88 px left inset in the header for the macOS traffic lights; the whole header is a drag region (`data-tauri-drag-region`) except its controls.
- Windows/Linux: use native decorations and drop the 88 px inset.
- Folder picking: `@tauri-apps/plugin-dialog` `open({ directory: true })`. Drag-and-drop a folder onto the window = same action (Tauri drag-drop event).
- Lockfile watching: Rust side (`notify` crate), debounced ~2 s, then rescan.
- Secrets (Anthropic API key, X bearer token, GitHub token, NVD key) live in the **OS keychain** (`keyring` crate), never in the config file. The UI only shows "In Keychain".
- Notifications: `@tauri-apps/plugin-notification` for new ACT NOW items; dock/taskbar badge = count of open ACT NOW items.
- App icon: the dependency helix on a dark teal plate. The front strand of accent dots forms an S, the back strand is dim, and one critical finding (`--crit`) glows in the centre. The drawing is `src-tauri/icons/icon.svg`; after changing it, run `pnpm tauri icon src-tauri/icons/icon.svg` and delete the `ios` and `android` folders it adds.
- Tray/menu bar icon (optional, phase 2): dot coloured by threat level.
- Settings is a screen in the main window (§16.8). Project setup and report detail are in-window sheets.

## 4. Main window layout

```
┌ header 52 ─────────────────────────────────────────────────────────────┐
│ [lights] ◎ Threat Board  [project ▾ path]  scan meta     ●LIVE [Rescan][⚙] │
├ threat summary (wraps) ────────────────────────────────────────────────┤
│ [THREAT LEVEL]  [Crit][High][Med][Low]              [Top action  Copy] │
├───────────────────────────────────────────┬────────────────────────────┤
│ Your exposure (flex 999 1 640px)          │ Live intel (flex 1 1 400px) │
│ tabs · filter pills                       │ count · Relevant|All|Act now│
│ table                                     │ card stream                 │
├ status bar 32 ───────────────────────────────────────────────────────────┤
│ ● source  ● source  ● source  ○ X off                ● AI triage · model │
└────────────────────────────────────────────────────────────────────────┘
```

- Below ~1100 px the two panels stack (exposure first). Each panel scrolls on its own; header, summary and status bar stay fixed.
- The table scrolls horizontally inside its panel below its 760 px min width.

### 4.1 Header

- **Project switcher** button: name (600) + path (mono, muted) + chevron. Menu lists projects, then "Add project…", then "Project settings…".
- Scan meta: "Scanned {relative} · {n} dependencies · {m} manifests". While scanning: "Scanning… {k} manifests" with a 2 px indeterminate bar under the header.
- **LIVE** indicator: accent dot with a soft pulse (off under reduced motion). Turns amber "DEGRADED" if any enabled source is failing, grey "OFFLINE" when no network.
- Rescan (secondary button), Settings (icon button, `aria-label`).

### 4.2 Threat summary

- **Threat level tile**, tinted with the level colour:
  - SEVERE (red): a vulnerability in a *direct runtime* dependency that's in CISA KEV, unhandled.
  - ELEVATED (orange): any open ACT NOW item, or any critical/high finding.
  - GUARDED (yellow): only medium findings / THIS WEEK items.
  - CLEAR (accent): nothing open.
  - Second line states the single reason in plain words.
- **Four KPI tiles**: count of vulnerable *packages* by highest severity. Clicking one filters the table.
- **Top action**: the one fix that removes the most urgency points. Button copies the package-manager command for the detected manager (`npm install`, `pnpm add`, `yarn add`, `pip install`, `go get`, `cargo update -p`, `composer require`, `bundle update`).

### 4.3 Exposure panel

Tabs: **Vulnerable** (default) · **Containers** (Dockerfile base images) · **All deps**.
Filter pills (multi-select toggles): Direct only · Has fix · Exploited.

Table columns: Severity (chip with label + CVSS) · Package (mono, row header) · Installed → fix (muted → accent) · Advisory (title + id line; id line may append "reported exploited" in red or "dev only") · Path ("direct" in accent, else "via {top-level parent}") · Fix button.

- Sort: severity desc, then exploited, then direct first. Column headers sortable.
- One row per package@version; multiple advisories on the same package collapse into one row showing the worst, with "+2 more" under the title.
- Critical rows get a faint red row tint.
- No fix available: fix cell shows "no fix yet" in muted; Fix button becomes "Details".
- Row click opens the report detail sheet in "finding" mode.

### 4.4 Live intel panel

Header: "Live intel", "{n} today · {k} relevant", segmented filter **Relevant** (default) · All · Act now.

**Intel card** anatomy, top to bottom:
1. Urgency badge (solid, 10 px uppercase): ACT NOW / TODAY / THIS WEEK / FYI.
2. Relevance tag (11 px, coloured like the badge): why it matched — `in lockfile · next 14.2.3`, `transitive · ws 8.17.0`, `provider · AWS`, `technology · PostgreSQL`, or `not in your stack`.
3. Source + relative time, right-aligned, muted.
4. Title (13–14 px, 600, max 2 lines).
5. One-line assessment (12 px, `--text-2`, max 2 lines): what it means for this project and the next step. Comes from AI triage when on, else a template from the heuristic.

Variants: ACT NOW card has a red tint + red border; relevant cards on `--raised`; FYI cards are borderless-on-panel, 72 % opacity, no assessment line.

Behaviour:
- New items slide in at the top (150 ms, fade + 8 px). If the user has scrolled down, don't move content — show a "{n} new" pill at the top of the list instead.
- Same CVE from several sources = one card; the detail sheet lists the others under "Related reports"; card meta says "· +3 sources".
- Ordering: urgency score desc within the last 24 h, then time.
- Click opens the detail sheet. Hover shows quick actions: Mark handled, Snooze, Not relevant.

### 4.5 Status bar

One item per enabled source: dot + name + time since last successful poll. Dot states: accent = OK, amber = rate limited / retrying, red = failing (tooltip with the error), hollow grey = off. Right side: AI triage state and model ("AI triage · Claude Opus 5.5", "AI triage off", "AI triage · no API key"). Clicking any item opens Settings › Sources & triage. When GitHub has a newer release of the app, an accent item at the right end says "Version 0.6.0 is out · See what's new" and opens the release page; its tooltip says to pull and run `pnpm install:app`. A system notification announces each new version once.

## 5. Report detail sheet

Slides in from the right over the board, 600 px wide, full height, dims nothing (the board stays readable). Esc or × closes. Same component for an intel item and for an exposure finding.

Sections in order:
1. **Header**: urgency badge, "Urgency {score} / 100", open-in-browser and close icon buttons.
2. **Title block**: title (Space Grotesk 22), source · time · "also seen in {n} other sources", chips for CVE id(s), CVSS, "Reported exploited" / "In CISA KEV".
3. **Why this hits {project}**: checklist of evidence. ✓ accent = confirmed match, ! amber = unknown that changes the answer, ✕ muted = checked and not applicable. Evidence types: package present (file), version in affected range (range shown), code signal (file path), provider/technology match, hosting/runtime caveat.
4. **Urgency breakdown**: stacked bar of score contributions + three columns (Severity / Exploited / Exposure) with points and a one-line reason each.
5. **Fix**: copyable command (mono, accent) + one line on breaking-change risk and any stopgap.
6. **AI assessment** (only when AI triage ran): label, model, age, "Re-run" link, 2–4 sentence verdict.
7. **Related reports**: one link row per other source.
8. **Footer actions**: Mark as handled (primary), Snooze 24h, Not relevant (tertiary, right). "Not relevant" asks once whether to mute this package / technology for the project.

## 6. Project setup sheet

Modal sheet 880 wide, two columns.

Left: Project name · Local folder (read-only mono path + "Choose…") with the reassurance line "Read-only. Nothing in the folder is changed or uploaded." · "Rescan when lockfiles change" checkbox card · Detected manifests list (path, ecosystem, package count; Dockerfile shows the base image).

Right: Technologies & providers.
- Typeahead input with a suggestion list (name + kind: technology / provider / custom). Enter on unknown text adds it as custom.
- **Detected from code** chips: dashed border, removable (removal is remembered, so a rescan doesn't re-add it).
- **Added by you** chips: accent tint.
- Helper copy: "News and posts that mention these count as relevant. Dependencies are matched automatically."

Footer: Remove project (destructive text button, confirm dialog) · Cancel · **Save & scan** (primary).

## 7. Settings › Sources & triage

Left nav: Projects · Sources & triage · Notifications · About.

**Intel sources** list, one row each: enable checkbox · name + one-line description · poll interval · status (dot + text). Defaults:

| Source | Interval | Needs |
|---|---|---|
| CISA KEV | 60 min | — |
| GitHub Advisories | 10 min | optional token (rate limit) |
| NVD | 30 min | optional API key |
| News & Mastodon (RSS) | 5 min | — ; "Manage feeds" opens a feed list editor |
| X / Twitter | 15 min | paid API bearer token; off by default; token field + "Save to Keychain" |

**AI triage** card: on/off · model select (Claude Opus 5.5 default; Sonnet 5.5, Haiku 5.5) · Anthropic API key (masked, "In Keychain") · scope radio: "Only reports that match your stack" (default, with an approximate daily count) or "Every report" (with cost hint) · privacy line: "Sent: report text, your technology list and matched package names. Never source code or file contents."

**Desktop notification for ACT NOW** toggle.

## 8. First run

Same window shell. Left panel is a centred drop zone: folder-plus icon, "Link a project folder", one-paragraph explanation, **Choose folder…** primary, "or drop a folder anywhere on this window", then three numbered step tiles (pick folder · add providers · watch the board) and a privacy line. Right panel already streams intel, unscored (no badges, just CVSS / "exploited" / "no score yet"), header "Unscored until a project is linked". Dropping a folder anywhere highlights the whole window border in accent and opens Project setup prefilled.

## 9. Scoring model the UI expects

Urgency 0–100 → band:

| Score | Badge | Meaning |
|---|---|---|
| ≥ 80 | ACT NOW | Relevant and dangerous; notify |
| 60–79 | TODAY | Relevant, fix within the day |
| 35–59 | THIS WEEK | Relevant, low practical risk |
| < 35 or not relevant | FYI | Shown dimmed, hidden under *Relevant* |

Relevance levels (drive the relevance tag and whether AI triage runs): `affected` (version in vulnerable range) › `present` (package present, range unknown) › `mentions` (technology/provider keyword) › `unrelated`.

Contributions shown in the breakdown: **Severity** (CVSS × ~6), **Exploited** (+25 for KEV or credible in-the-wild reports), **Exposure** (direct runtime dep > transitive > dev-only), multiplied down by relevance (affected 1.0, present 0.8, mentions 0.6, unrelated 0.25).

## 10. Data shapes for the UI

```ts
type Severity = 'critical' | 'high' | 'medium' | 'low' | 'unknown';
type Band = 'act_now' | 'today' | 'this_week' | 'fyi';
type Relevance = 'affected' | 'present' | 'mentions' | 'unrelated';

interface Finding {            // one row in Exposure
  id: string; cve?: string; aliases: string[];
  package: string; ecosystem: string; version: string;
  fixedIn?: string; direct: boolean; via?: string; devOnly: boolean;
  severity: Severity; cvss?: number; exploited: boolean; inKev: boolean;
  title: string; files: string[]; moreAdvisories: number;
}

interface IntelItem {          // one card in Live intel
  id: string; source: 'kev' | 'github' | 'nvd' | 'rss' | 'x';
  sourceLabel: string; url: string; publishedAt: string;
  title: string; summary: string; cves: string[]; cvss?: number;
  exploited: boolean; alsoSeenIn: { sourceLabel: string; url: string; title: string }[];
  triage: {
    score: number; band: Band; relevance: Relevance;
    tag: string;                // e.g. "in lockfile · next 14.2.3"
    assessment?: string;        // one line for the card
    evidence: { kind: 'ok' | 'unknown' | 'no'; text: string }[];
    breakdown: { label: string; points: number; reason: string }[];
    fixCommand?: string; fixNote?: string;
    ai?: { model: string; at: string; verdict: string };
  };
  state: 'open' | 'handled' | 'snoozed' | 'dismissed';
}

interface SourceStatus { id: string; label: string; enabled: boolean;
  state: 'ok' | 'rate_limited' | 'error' | 'off'; lastOkAt?: string; error?: string; }
```

## 11. States to build

| Where | State | Treatment |
|---|---|---|
| Header | scanning | "Scanning…" meta + indeterminate 2 px accent bar |
| Exposure | no vulnerable deps | Accent check icon, "No known vulnerabilities in 1,284 dependencies", last scan time |
| Exposure | scan error (bad lockfile) | Inline amber banner naming the file and parser error; other manifests still listed |
| Live intel | Relevant filter empty | "Nothing about your stack in the last 24 h" + "Show all" link |
| Live intel | loading first poll | 4 skeleton cards (static under reduced motion) |
| Source | failing | Red dot in status bar; banner in Settings row with error + "Retry" |
| Global | offline | LIVE → OFFLINE grey; cards keep last data; status bar "Offline since 14:02" |
| AI triage | no key / refused / error | Cards fall back to heuristic assessment; detail sheet hides the AI section and shows "AI triage unavailable: {reason}" in muted |

## 12. Interaction & keyboard

- `⌘R` rescan · `⌘,` settings · `⌘1` / `⌘2` focus Exposure / Live intel · `J` / `K` move through cards or rows · `Enter` open detail · `Esc` close sheet · `H` mark handled · `S` snooze · `⌘C` in detail copies the fix command.
- Focus ring: 2 px `--accent` outline, 2 px offset, on every interactive element.
- Copy actions show a 1.5 s "Copied" toast bottom-centre.

## 13. Motion

- Sheet: 200 ms ease-out slide from right; modal sheets 160 ms fade + 8 px rise.
- New card: 150 ms fade + 8 px drop. LIVE dot pulse 1.6 s.
- `prefers-reduced-motion: reduce`: no pulse, no slides (instant), skeletons static.

## 14. Accessibility

- Real `<button>`, `<a>`, `<input>`, `<table>` with `scope` headers; tablists use `role="tablist"`/`tab`/`aria-selected`.
- Icon-only buttons have `aria-label`. Status dots always have adjacent text.
- The live intel list is an `aria-live="polite"` region announcing only ACT NOW additions.
- All text ≥ 4.5:1 against its background (tokens above are chosen for this); 11 px labels only in `--muted` or lighter.
- Minimum hit target 28 px in dense table/toolbar areas, 40 px for primary actions.

## 15. Copy rules

- Sentence case everywhere except badges (uppercase).
- Say what to do, not just what happened: "Upgrade to 14.2.25", "Schedule the minor-version upgrade window".
- Relative times in lists ("3m", "1h"), absolute on hover and in the detail sheet.
- Never claim certainty the data doesn't have: unknowns are shown as amber "!" evidence lines, not hidden.

---

## 16. Version 2 · Glass ops (proposed)

Canvas page **v2 · Glass ops**. It is a new look for the same app: the data, scoring and behaviour in §4–§15 stay as they are, except where this chapter says otherwise. When v2 is built, this chapter replaces the look in §1–§2 and the layouts of the screens below. The v1 page stays on the canvas for comparison.

| Artboard | What it defines |
|---|---|
| Overview — exposure globe (`V2Overview`) | New start view: the situation across all projects at a glance |
| Board — exposure and live intel (`V2Board`) | The split view from §4 in the new look |
| Report detail — sheet (`V2Report`) | §5 in the new look, with the urgency ring and "Apply on a new branch" |
| Settings — sources (`V2Settings`) | Settings window, Sources tab |
| First run (`V2FirstRun`) | §8 in the new look |
| Project setup — sheet (`V2ProjectSetup`) | Per-project sheet: coverage, lockfiles, images, how fixes are made |
| Components and states (`V2States`) | The gauge at all four levels, map hover, focus and calm states, controls, busy and error states |
| Motion (`V2Motion`) | Every animation playing, with timing tokens and rules |

### 16.1 Direction

- **A control room, not a spreadsheet.** Deep teal-black, frosted panels and light-weight large numbers, so the window reads at a distance on a second monitor.
- **One hero per screen.** On Overview it is the exposure globe. Everything else is a supporting panel.
- **Glow means "look here".** Only the accent and the severity colours glow, and only on things that need attention (act-now dots, the gauge needle, the primary button). Nothing else glows.
- **Kept from v1:** relevance beats volume, every alert carries its fix, the score is always explained, no emoji, and colour is never the only signal (labels stay).

### 16.2 Tokens (replace §2 colour)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#05090B` | Window. A single soft radial glow (the accent at 8 %) sits behind the hero; no other gradients |
| `--glass` | `rgba(13,23,27,.72)` + `backdrop-filter: blur(18px)` | Panels |
| `--glass-edge` | `1px rgba(125,211,200,.12)` + `inset 0 1px 0 rgba(255,255,255,.05)` | Panel border and top highlight |
| `--tile` | `rgba(255,255,255,.035)`, border `rgba(125,211,200,.07)` | Cards, rows and KPI tiles inside a panel |
| `--text` | `#E8F3F1` | Primary text |
| `--text-2` | `#A7BAB7` | Secondary text |
| `--muted` | `#7F9592` | Meta and labels (5.5:1 on a panel; don't go darker) |
| `--accent` | `#45E6D2` | Live, primary buttons (text `#032421`), fix versions, focus ring, healthy packages |
| `--accent-wash` | `rgba(69,230,210,.12)`, border `.28–.35` | Selected tabs, rail item, scope pill |

**Themes and modes.** The values above are the default: the Teal theme in dark mode. Settings › Appearance offers four more themes (Violet, Lime, Magenta and Graphite), and each comes in a dark and a light mode. A theme changes the window, chrome, panel and menu colours, the tint of the hairlines, the three text colours and the accent (with its wash, glow and the text on it); everything that glows in the accent glows in the theme's accent, the globe and the dependency helix included. Accents stay clear of the severity hues, so nothing in a theme reads as a finding. Light mode puts dark text on light surfaces with a deeper accent, turns the white highlights and black wells of the dark mode into faint grey ones, and darkens the severity colours and their text so they keep their contrast (critical `#D93636`, text `#B42222`; high `#E07A14`, text `#A3530A`; medium `#D4A90B`, text `#806400`; low `#2F86D6`, text `#1D68AD`). The mode is Dark (the default), Light or Match the system, which follows the system as it changes. A sun or moon button in the title bar switches between dark and light at once. Both choices are remembered between restarts (`theme` and `mode` in local storage) and applied before the first paint.

Severity colours are the same in every theme and keep their meaning and lightness order: critical `#FF6161` (text `#FF9494`), high `#FF9F45` (text `#FFBE85`), medium `#F4CF4E`, low `#7CC4FF`. Chip backgrounds are the solid colour at 12–14 % alpha.

**Type.** Same three families. Big numbers move to **Space Grotesk 300** (KPI 30–36 px, the summary headline 17 px at 400). Panel titles are Space Grotesk 500 at 17 px. Section labels are 11 px uppercase with letter-spacing .12em.

**Shape.** Radius 18 px for panels, 22 px for sheets and dialogs, 12–14 px for tiles, 10 px for buttons and inputs, 6 px for chips, 999 px for band pills. Buttons are 38 px tall (30 px small). Icon buttons are at least 36 px, and rail items 44 px.

### 16.3 Shell

- **Icon rail** (72 px, left): logo, **Overview**, **Board**, **Exposure history** (a search form over the lockfile history, with a results table and how far back each project goes), **What changed** (opens the changes sheet), **Situation room** (§16.15), and Settings at the bottom, which opens the settings screen, with the app's version under it ("v0.5.0", 10 px mono in the muted colour; read out as "Version 0.5.0"). The active item gets the accent wash and a soft glow. Each item has an `aria-label` and a tooltip. On macOS the rail starts below the traffic lights, and the top bar is the drag region.
- **Top bar**: the view title (Space Grotesk 26/500) with a one-line context under it ("4 projects · 2,850 installed packages · checked 2 min ago"). Then the project switcher (§4.1) on every screen but Overview, which always shows all projects and has none. Then LIVE and **Check now**.
- The rail and top bar are the same on every view.

### 16.4 Overview (new view)

The window opens here, in one of two modes chosen with Projects · Map and remembered between restarts (`overview-mode` in local storage). Projects is the default.

**Projects.** The overview leads with the projects themselves, so it answers which project needs you and what to do there.

- **Status band** (full width): the threat gauge in its compact form, the four severity counters in one row ("Open findings · 21 packages in 4 projects"; a counter opens the Board filtered to it), and Since you last looked.
- **Projects** (grows with the window): a header with the count filter All · Act now · All clear, a Sort menu (Most at risk, Name, Most packages, Last checked) and the Projects · Map switch. Then one card per project, at least 400 px wide, as many side by side as fit, at most four; on a wider window the cards grow instead. A dashed "Add a project" tile closes the grid.
  - **Card.** The project's emblem ringed in the colour of its worst open finding, its name with "n new", where it lives (path or `github.com/owner/repo · branch`), a badge "Critical project" or "Low importance" unless its importance is normal, and a chip for its worst finding with the highest CVSS score of its most urgent one. Then its dependency helix in small (136 px, up to 400 packages): the same breathing, spinning helix as on the project's detail (§16.13), with smaller dots and lines and without names or the project's letters. It is a picture read out as "Dependency helix of <project>: n vulnerable packages" and cannot be turned, zoomed or clicked; the full helix is on the project's detail. Each card's cloud stops drawing while it is off screen. Then a bar of open findings by severity with "7 open · 1 critical · 2 high …", the last 14 days as a sparkline with "+1 this week" (warm when up, accent when down), and "packages · lockfiles · checked ago". Then the one thing to do next: an Act now or Next pill, `actionTitle()` ("Update next to 14.2.25"), its reason and "also fixes docs-site" when the same update fixes another project; Copy fix when there is a command, Show the fix (the package sheet) otherwise. With nothing open the card says every installed package was checked and none is vulnerable. "Open <project>" leads to its detail (§16.13).
  - **Most at risk** orders by the most urgent finding of each project (`urgency()`, as Act now does), then by how many are open. Among projects in the same state (something to act on, something open, nothing open) critical ones come first and those of low importance last (§16.21).
  - **The trend** is worked back by the backend (`trends`) from what is open now and the event log the briefings use: a package that appeared since a day was not open then, and one resolved since was. Before the log begins a project keeps its count. Other risks and dismissals are not counted.
- **Right column (300–360 px)**
  - **One fix, several projects.** A grid of the vulnerable packages that more than one project has, most urgent first, against the projects that have them (columns are emblems). Each row has the severity chip, the package (opens its sheet) and "14.2.25 fixes 2 projects", the highest fixed version among them, or "No fix yet in every project".
  - **Daily summary** and **Live intel**, as below.
- **Threat over time** (full width): see below.
- **Security posture** (full width, last): §16.17.
- Below 1,180 px everything stacks: status, projects, the right column, Threat over time, then Security posture.

**Map.** The layout before the projects came first: three columns over a bottom row.

- **Left column (280–320 px)**
  - **Threat level gauge.** A half-circle of 41 ticks split into four bands: Clear (accent), Guarded, Elevated, Severe. Ticks are lit up to the current level and the rest stay at 22 %. A glowing needle dot marks the level, with "3 of 4" in the centre. Under it come the level word (Space Grotesk 26, in the level colour) and the one-line reason from `threatLevel()`.
  - **Open findings.** A 2×2 grid of KPI tiles (critical, high, medium, low): the count, a 7-day sparkline in the severity colour, and the change since the board was last marked as seen. Clicking a tile opens the Board filtered to that severity.
  - **Since you last looked.** New, more urgent and resolved counts, plus Show changes and Mark as seen.
- **Centre: the exposure globe** (§16.5). It is the only panel that grows with the window.
- **Right column (280–360 px)**
  - **Daily summary.** An "On this computer" pill, the headline, and up to 3 points, each with its band pill and an Open link. The footer says which model wrote it and when.
  - **Live intel.** The 3 most urgent items that concern you, and "Open stream" (which goes to the Board).
- **Bottom row**
  - **Act now.** A table of the top findings that need action, across projects: severity chip, package, the projects it is in, installed → fix, why now, and the fix action. The first row's action is the primary button. "Apply on branch" when a fix plan exists, "Copy fix" or "Copy removal" otherwise.
  - **Intel, last 24 hours.** One bar per hour, stacked: act-now (critical colour), relevant (accent), other (muted). The big number is how many reports concern your code.

**Threat over time** closes both modes, full width. Its chart is one quiet line, as on the project detail (§16.13), over the last 30 days, 90 days or year (30 days by default): the open findings at each recorded point as a step line in the accent with a soft glow and a faint wash under it, scaled to the most in the range, and the number to act on now as a dashed line in critical text under it. Pointing at a step gives its dates and counts ("7 open: 2 crit · 3 high · 2 low, 2 to act on now"). Along its foot a 3 px strip shows the level at each stretch in its gauge colour, muted; pointing at it names its level, dates and reason. Under it the first recorded day (or the start of the range) and "now". Above the chart, the time at each level in the range ("Elevated 5 days"), and the findings now, at most (with when), and how they moved in the range ("+1 finding in 30 days", or "no change"). Below it, a key for the lines and the strip, and the six latest changes of level, newest first, each with its reason and counts ("Guarded → Severe · next: exploited in attacks, used directly · 5 open: 1 crit · 2 high · 2 low · Dec 3"). With nothing recorded yet: "No level recorded yet. It is recorded at every check from now on." It covers all projects together: at each recorded change, the worst level of any project, its reason prefixed with that project's name ("docs: 1 package needs action"), and every project's open findings added up. A project counts from its first recorded point. Its header has "Save weekly report", which asks where to save a Markdown file (`security-report-2026-12-18.md`) and writes the last seven days: the threat level now and a week ago, open findings and their change, new, more urgent and resolved findings, fixes applied, a table of the projects, what to act on now with the size of each upgrade, and package health risks. It is saved only where the user chooses.

With one project, the map has a single hub in the middle. With no findings, the gauge shows Clear, the map has no lit dots, and Act now reads "Nothing needs action. 2,850 packages checked."

### 16.5 Exposure globe

A globe you can turn and zoom. Each project holds a region of it, and its installed packages spread out from it. The angle from the project means something, as distance from the centre did on the flat map this replaced: the farther out a package sits, the deeper the dependency. The closer you look, the more it names. Choosing a project morphs the globe into one of that project alone, with its emblem at the front.

- **Mapping (all projects)**
  - **Project:** an emblem (a hexagon with two letters from its name, "AW" for acme-web), ringed in the colour of its worst open finding. The radius grows with the square root of its package count (10–22 px, up to 1.8 times that zoomed in). Its name sits below it, or above when that place is taken, with "packages · findings" under the name. Up to six projects stand round the front, 0.35 + 0.12 × n radians from it, so all of them show at first; more are spread evenly over the whole globe. **This computer** is one more region when "Check this computer" found tools, with a screen in place of letters.
  - **Region:** a faint circle round each project, reaching about half way to its nearest neighbour, larger for projects with more packages.
  - **Package dot:** one installed package (up to 3,000 in all, shared by package count; direct ones first). By depth, as fractions of the region: direct (declared, or imported by the code) 0.16–0.42, indirect 0.42–0.74, development only 0.74–1. Placement is seeded by the package and version, so a dot keeps its place. Until the installed packages are loaded, stand-in dots show how many there are.
  - **Lit dot:** an open finding, on its package's dot, in its severity colour, with a line along the surface to its project. Act-now dots pulse every 2.2 s.
  - **Shared dot:** the same vulnerable package in several projects is one dot between them, with a dashed, flowing line to each, labelled "×2". Past four projects these lines show only while you point at the dot.
  - **Grid and sweep:** faint parallels and meridians every 30°, and one brighter meridian that circles the globe in 12 s (3 s while a check runs).
- **Focused on one project.** It is alone, at the front, with a large emblem (34 px), its name in 16 px and "packages · findings" under it. Its packages wrap round the globe out to 1.95 radians: direct and indirect ones face you, and development-only ones are on the back. Dashed rings mark the depths, labelled Direct, Indirect and Development only on the point of each ring nearest to you. Lines show only for the finding you point at. "All projects" in the top-left corner, or clicking the emblem again, goes back.
- **Morph.** Choosing a project or going back takes 1.1 s, eased. Every dot that is in both views moves along the surface to its new place; the others fade out or in. The globe dips to 86 % half way, and the camera turns to face the new front at zoom 1. New data for the same view moves things into place in 0.4 s without moving the camera.
- **Detail.** What the globe names depends on the zoom (zoomed in 1.6 times further when focused on a project):
  - Below 1.6×: project names (with their details up to four projects), and act-now, critical and high findings.
  - From 1.6×: every finding, and every project's details.
  - From 3×: the names of direct packages; pointing at a package shows its version, depth and project.
  - From 6×: the names of all packages. From 9×: their versions too.
  - Labels never overlap. A label that does not fit tries the other side of its dot, then above and below; findings go first, then direct packages.
- **Callouts.** Up to 2 frosted cards for the act-now findings, pinned to the top-right and bottom-right corners. A line in the critical colour joins each card to its dot, with an elbow, while the dot faces you.
- **Flat.** A second layout, chosen with Globe · Flat in the card's header and remembered between restarts (`map-layout` in local storage). One set of dependency rings for every project, the same rings as the project detail (§16.13), with findings lit by the same filter.
  - **Cluster.** The projects' emblems sit together in the middle: one alone at full size, up to seven in a circle, more packed in a disc, each smaller as there are more, never reaching the Direct ring. Each emblem is ringed in the colour of its worst lit finding; This computer shows "PC". Above the chart a legend names each emblem's letters, with its package count and findings.
  - **Packages.** A package installed in several projects is one dot, on the ring where it sits shallowest; the ring counts count it once. At most 1,400 dots in all.
  - **Findings.** A vulnerable package in several projects is one finding. Its chain is drawn from the project where it sits shallowest; every other project that has it joins the chain's first package (or the dot) with a dashed line. Its name says where it is: "qs 6.0.0, medium, pulled in by express › qs, in shop, panel".
  - **Focus.** An emblem is a button: it focuses on its project, which is then drawn alone in the middle, and again goes back; so does "All projects". This computer's emblem is a picture.
- **Filter.** Vulnerable (default) / Act now / New since seen. The filter decides which dots are lit. A callout whose finding the filter leaves out is hidden, and with nothing lit the pill says so: "Nothing to act on now" or "No new findings since you last looked".
- **Interaction**
  - Drag to turn the globe; it drifts on a little after you let go. Scroll or pinch to zoom (1–16×) towards the pointer. Double-click empty space to zoom in on it. + and − zoom, and the third button turns it back to the front at 1×.
  - Left alone for 8 s at less than 1.3×, with nothing pointed at, the whole globe turns (one turn a minute).
  - Pointing at a lit dot grows it and shows where it is used: its lines turn solid and glow, the projects that have it are ringed, and everything else fades to 18 %. A tooltip opens to the right of it (to the left near the right edge) with the severity, package and version, projects, whether it is direct, and the fix. It follows the dot while the globe turns. Clicking opens its detail sheet.
  - Clicking a project focuses the map on it, and "Open <project>" appears in the card's header to open its detail (§16.13). The rest of the overview stays on all projects, and the Board keeps its own project. This computer is not a project: it cannot be chosen.
  - Keyboard: the globe takes focus; arrow keys turn it, + and − zoom, 0 resets. Tab then moves through a list of the findings in order of urgency and the projects (visually hidden). Focusing one turns the globe to bring it to the front and shows its tooltip; Enter or Space opens a finding or focuses on a project.
  - With Reduce Motion on, nothing spins, drifts, flows or pulses, and morphs and camera moves jump to their end.
- **Rendering.** The whole globe is one canvas, drawn in a single loop that runs only while something moves and stops while the globe is off screen or the window hidden. Orthographic projection; parts on the back are left out, apart from package dots, which show faintly through. Dots are filled in a few batches by opacity. The camera lives outside React: turning or zooming the globe renders no component. The tooltip, callouts, buttons and the list for the keyboard are HTML on top. The card has no height of its own; it fills the overview's row and is at least 520 px tall stacked on a narrow window. The globe's radius is 42 % of the shorter side of the card.
- **Accessibility.** The canvas is named with a summary ("Exposure globe: 2,850 installed packages in 4 projects; 9 vulnerable packages") and how to use it from the keyboard. Every lit dot and project is also a button in the list, with a full name ("next 14.1.0, critical, acme-web and docs-site"; "shop: 120 packages, 1 crit"); This computer is an image with the same kind of name. Every lit dot is also in the Act now table and on the Board.

### 16.6 Board (v2)

The same content and behaviour as §4, in the new look:

- **Summary strip.** Threat level (a mini gauge, the level word and the reason, on a panel with an orange edge and glow when Elevated or worse), four KPI tiles, and the top action with **Apply on branch** as the primary button.
- **Changes strip.** A thin accent-tinted bar: "2 new, 1 more urgent, 1 resolved since you last marked the board as seen", with Show changes and Mark as seen.
- **Exposure panel.** Tabs Packages / Risks / Images with counts, a Relevant / All / Dismissed switch, and then the table. The table has no zebra striping; rows are split by hairlines, and the first act-now row gets a 5 % critical tint.
- **Live intel panel** (360–440 px). A STREAMING marker, the For you / All switch, search, then cards. A card has a band pill, the time, the title, what it concerns ("next 14.2.3 · direct"), and the sources. The selected card has the accent wash.
- **Risks tab kinds.** Secrets, Code, Actions, Pipeline, New releases, End of life and Install scripts are always offered; the others appear when something of their kind is found. A Code entry is one rule in one project: "Shell command built from variables in deploy.ts", the places as `path:line` (up to 25), the CWE in the detail, and "More about this" opening the CWE or the Opengrep rule. Dismiss reasons: Nothing from outside reaches it, Wrong match, Fix is planned (30 days), Accepted risk. Settings, Checks & alerts has "Check your code for risky patterns", and under it either that Opengrep is installed and runs once a day, or a link to install it.
- **The two panels are the same height.** The intel list scrolls inside its panel and ends with a footer: "16 more for you · 140 not about your code", plus Show all.

### 16.7 Report detail (v2)

The sheet keeps the §5 order. These parts change:

- An **urgency ring** at the top right (76 px, critical colour, the score in its centre) replaces the "Urgency 92 / 100" text.
- **Why this hits {project}** is one tile, with a check-mark chip per confirmed reason and an "!" chip per unknown.
- **The urgency breakdown** uses horizontal bars (severity, exploited, exposure) with the points on the right.
- **Upgrade risk.** Under the Fix line, the size of the step from the highest installed version to the fix, from the first number that changes: "Patch upgrade from 4.17.15. It should not change how the package behaves." or, in the high colour, "Major upgrade from 14.1.0, which may break things. Read the release notes and run your tests before you merge." Before 1.0 a minor step counts as breaking, and so does a patch step before 0.1. When deps.dev knows a newer release than the fix: "15.2.0 is the newest release". "Release notes" opens the source repository's releases on GitHub, or the registry page. Package tables show it under installed → fix as "major upgrade · may break".
- **The Fix block** is accent-tinted. It holds the command with Copy, the stopgap advice, **Apply on a new branch** (primary) with the "Run the tests afterwards" checkbox, and the line "Creates fix/next-14.2.25 in a separate worktree. Your checkout is not touched and nothing is pushed."
- **The "AI assessment" block is removed.** The app writes its summary on this computer (Daily summary); it does not send reports to a cloud model.

### 16.8 Settings and first run (v2)

- **Settings** is a screen of its own, opened from the gear at the bottom of the rail, `⌘,`, the project menu or the status bar. A panel fills the workspace, with a left section list (Checks & alerts / Sources / Services / GitHub / Appearance) and the chosen section beside it, its text kept to 860 px. It holds what applies to all projects; what belongs to one is in the project settings (§16.21). It is reachable before the first project. Each source row shows its name, what it is, how often it is read, its status (OK with age, a warning reason, or "Needs an API token") and an on/off switch. Under the list come "Add a source" (an RSS or Atom address, or an X search) and the X API token, which is stored in the Keychain.
- **First run.** A faint, unlit map fills the main panel. In front of it is a dashed drop card: "Link your first project", the body text, Choose folder…, and the privacy line. Three step tiles run along the bottom: Pick the folder · Watch the board · Fix on a branch. Live intel runs unranked on the right.

- **Appearance.** "Appearance", a line saying severity colours are the same in every theme, the Mode switch (Dark · Light · Match the system), then one card per theme in a grid: a small preview drawn in that theme's own colours (its window, an accent bar with its glow, a hairline and three severity dots), in the mode in use, the theme's name and a one-line description. The cards are radio buttons in a group named "Theme"; the chosen one has an accent border and glow. Choosing one switches the whole window at once. Under the themes, "Demo data" with one checkbox, "Show demo data instead of your projects", and a hint that it is for screenshots and that nothing can be changed while it is on. Turning it on swaps the whole board for the demo projects at once; a change tried on them shows a toast saying demo data is shown and where to turn it off.

### 16.9 Project setup (v2)

A sheet that opens from a project pill's menu.

- **Header:** a two-letter tile, the project name, its path, the time of the last scan and the package count, plus Show in Finder and Close.
- **Coverage banner,** shown only when something can't be checked. It names the file, says what is missing and how to fix it. Example: "14 requirements without an exact version (==) cannot be checked. Pin them, for example with pip freeze."
- **Lockfiles and manifests:** a table of file, ecosystem, packages and status (Read, or the warning, such as "14 not checked").
- **Container images:** a table of image, the file it was found in, and the last Trivy scan ("2 high · 1 fixable", "Clean", "Floating tag").
- **Fixes on a branch:** three read-only tiles (Git branch, package manager, test command) and one line explaining that fixes are made in a separate worktree and never pushed.
- **Footer:** Stop monitoring (a red-tinted secondary button, confirmed in a dialog), "The folder itself is not touched", and Scan again.

### 16.10 Components and states

The `V2States` artboard is the reference for:

- **The gauge at each level:** Clear, Guarded, Elevated, Severe. Lit ticks stop at the level, and the needle sits in its band.
- **The map:** the hover and focus tooltip, a project in focus, and all clear.
- **Controls:**
  - The primary, secondary, focused and disabled buttons. The focus ring is a 2 px accent outline at 2 px offset on every control.
  - Severity chips, and band pills.
- **Checking:**
  - A 3 px accent bar under the top bar, and "Checking mobile-app · 3 of 4 projects" with a count.
  - Check now becomes "Checking…" and is disabled.
  - Numbers update only when a project finishes.
- **Writing the daily summary:** three skeleton lines and "Writing on this computer".
- **A project that can't be read:** a red-tinted banner that names the project and the likely cause, and says the last scan is shown.

### 16.11 Motion

The board should feel alive, not busy. Motion has two jobs: quiet ambient movement that shows the board is watching, and clear motion when something changes. `V2Motion` plays every animation; Overview and Board use them in place.

**Tokens**

| Token | Value | Used for |
|---|---|---|
| `--t-fast` | 120 ms | Hover, press, focus ring |
| `--t-base` | 200 ms | Tabs, switches, sheet closing, scrim |
| `--t-move` | 320 ms | Arrive, collapse; sheet opening is 280 ms |
| `--t-slow` | 600 ms | Gauge settle, first-load draw |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | Everything that enters or moves |
| `--ease-spring` | `cubic-bezier(.34,1.56,.64,1)` | Gauge needle only |

**Ambient loops**

- **Twinkle:** about 1 in 20 healthy dots fades to 20 % and back over 5 s, each at its own offset.
- **Sweep:** a soft light wedge circles the projects every 10 s at half strength. While a check runs it speeds up to one turn per project (about 2.5 s) and the 3 px progress bar runs under the top bar.
- **Pulse:** a ring grows out of each Act now dot every 2.2 s.
- **Flow:** dashes on the shared-package curves move along them, 1.4 s per cycle, linear.
- **Breathe:** when there is exactly one top action, its button glow swells every 3.2 s. It stops after the first click.
- **Live marker:** the LIVE / STREAMING dot keeps its 1.8 s pulse.
- The gauge needle glows softly every 3 s.

**Event motion**

- **Arrive:** a new report drops 12 px into the stream in 320 ms while older cards move down, and an accent ring fades over 3 s. A new finding's table row gets a short accent flash. Several arrivals at once are grouped into one.
- **Settle:** when the threat level changes, the needle swings to its new band with a spring (600 ms), and ticks light up 20 ms apart.
- **Count:** KPI numbers count to their new value in 400 ms, in tabular figures. The "since seen" line fades in under them.
- **Sheet:** report and project sheets slide in from the right in 280 ms and the board behind dims; closing takes 200 ms.
- **Resolve:** a fixed or dismissed row flashes accent, shows "Fixed" for a moment, then folds away in 320 ms and the rows below move up.
- **Draw:** on the first load of each launch, sparklines draw left to right (1.2 s) and bars grow from the baseline, 25 ms apart. A later refresh only changes values.

**Rules**

- Motion means something changed or needs you. Nothing moves just to decorate.
- No more than 3 loops are visible at once: the globe's sweep and idle spin (counted as one), one group of pulses, and either flow or breathe.
- Pause everything when the window is hidden or minimised, and on battery saver. Tauri: listen for the window's focus and visibility events.
- With Reduce motion on (`prefers-reduced-motion`), every loop stops, entrances become 120 ms fades, and numbers change without counting.
- Animate only `transform` and `opacity` where you can. The globe's spin, pulse, flow and sweep are drawn on its canvas in one loop, which pauses when it is off screen or the window is hidden, and stops once nothing moves with Reduce motion on.

### 16.12 Briefings

One briefing a day about what happened in the 24 hours up to a set time (06:00 unless changed under Settings › Checks & alerts). The fourth screen in the rail, `⌘4`.

- **Layout.** A list on the left (300 px, sticky): a search field, then the briefings grouped by month, newest first. Each entry shows the weekday and date, the headline on one line and the counts ("2 new, 1 resolved, 1 needs action"). The chosen briefing fills the rest.
- **A briefing.** The date and the 24 hours it covers, the headline, then the model's narrative when a model wrote one: violet label and a violet rule on its left, as everywhere text comes from a model. Then the sections, each only when it has something: New or more urgent, Resolved, Still needs action, Dependency changes, Fixes applied, In the news. A row is a severity chip (a check for good news, a dot for notes), the item with its project, a muted detail line, and Open when the finding is still on the board. News titles link to the report. A section shows 12 rows and says how many were left out.
- **Search** matches every word, in any order, against everything a briefing says, including the projects.
- **Empty.** Before the first briefing: "No briefing yet", the time it will be written, and the button to write it now.
- The overview's daily summary is the latest briefing's narrative, with "Open the briefing".

### 16.13 Project detail

One project in depth, opened with "Open <project>" in the exposure map's header once a project is in focus. It has no button in the rail; Overview stays marked while it is open, and the breadcrumb "Overview / <project>" leads back. With no project in focus it asks which one to show.

- **Layout.** One surface, like the situation room (§16.15): a single glass sheet whose parts are divided only by hairlines, with the glow behind the cloud. At the top, a header with the breadcrumb, the project's name and a chip for its worst open finding, where it lives, its lockfiles and package count and when it was checked, plus Show in Finder (Open on GitHub for a monitored repository) and Project settings. Below it the stage: the dependency helix or the paths, with the open findings over time as a line under it (together 78 % of the window's height, 560 to 880 px), kept clear of the readout on its left, with its legend along the bottom. The readout of §16.15 is drawn over the stage's top-left corner ("Threat level · <project>", the level, its reason, the open findings by severity, each opening the Board filtered to it) with the Light up toggle under it. All its numbers, the four severity counts and then the four posture numbers of §16.17, stand in one column on the same left edge as the level: 26 px (20 px on a stage up to 680 px high), each with its label beside it in 13 px, and a hairline between the two groups. Down the right edge (300 to 400 px), "Findings in <project>" with "On the board", then "Intel about <project>" (at most six reports, as rows). Under the stage a strip of three columns: Lockfiles, By depth and Since you last looked. Then, across the full width, the prompt for your agent. The layout follows the width the screen gets, not the window, so it adapts smoothly as the window is resized: under 1,100 px everything stacks (stage, findings, strip, prompt), and under 760 px the strip becomes one column. On a stage under 680 px the readout sits above the cloud instead of beside it, with its numbers in rows as in the situation room. The cloud is drawn as large as its space allows.
- **Dependency helix.** A 3D object on a canvas that looks alive. The project is a lit core in the middle (a sphere shaded in the accent, ringed and glowing in the colour of its worst lit finding, with its letters), and its installed packages wind once round it, from top to bottom, as a helix: a band of dots (up to 40° to either side, densest in the middle) in four loose shells that turn in step, from the inside out: Direct (accent, the largest dots), Indirect (accent), Deep (text colour) and Development only (muted). Each package keeps its spot every time; a dot may sit a little inside or outside its shell, so the shells read as one band. Faint threads run from the core to every direct dependency. Dots fade and shrink with distance, and the ones behind the core are drawn behind it. The helix breathes: slow swells roll over its surface (up to 7 % of its radius) and each dot has a small breath of its own, so its outline keeps changing. Each vulnerable package is a glowing dot in its severity colour on the shell of its depth, the findings spread evenly round the cloud so none hides another, with a line from the core through the packages that pull it in, bending a little on the way. Act-now findings pulse and their line flows. The filter (Vulnerable · Act now · New since seen) dims what it does not light. With six findings or fewer they are named; with more, the one pointed at or focused is named, with the packages on its chain. Drag to turn the cloud (sideways round, up and down within limits), scroll or pinch to zoom (0.7× to 2.6×); left alone for 3 s it spins once every 50 s. Clicking a finding opens its details. Every finding is also a button for the keyboard and screen readers ("lodash 4.17.15, critical, declared by the project"); focusing one lights it, and the cloud shows the focus ring. With Reduce Motion it holds its shape and does not spin, pulse or flow. The loop pauses while the cloud is off screen or the window is hidden. The overview's flat map keeps the rings (§16.5).
- **Helix or Paths.** A toggle in the stage's top-right corner switches what the stage shows; the choice is kept between restarts (Helix first). In the helix's legend "See how they get in" also leads to the paths while there are findings. The readout, the Light up filter and the line of open findings stay where they are.
- **Paths.** For following up on a finding: read from left to right, one column per depth (Direct, Indirect, Deep, Development only). At the top each column says how many packages it has and how many are vulnerable, over a block of dots, one per package (27 across; the vulnerable first, in their severity colour). When a depth has more than 540 packages a dot stands for 2, 5, 10 … of them, and a line says so. Below, one row of 44 px per finding, in the order of the findings list: a line in its severity colour from the project's emblem through the packages that pull it in, each a small ring in the column of its depth, to the vulnerable package, a glowing dot with its name, New badge, CVSS score and fixed version. A longer chain ends in "name +n" under Deep; a development-only one is dashed and names its parent in front ("vite › postcss"). Act-now rows are tinted with a thicker line, and one the project declares itself says why. Rows the filter does not light are dimmed. Each row is a button that opens the details and is read out with its whole chain and fixed version. With more rows than fit, the paths scroll inside the stage. On a stage up to 900 px wide a development-only row leaves out the parent and the score, which its title still gives.
- **Findings.** The column is as tall as the stage and the strip beside it, and scrolls inside it under a fixed header, so many findings do not make the page longer. One card per finding, most urgent first: severity chip with the highest CVSS score, name, installed → fixed version, the path from the project to the package ("acme-web › tailwindcss › fast-glob › micromatch"), and why it is ranked as it is. A card opens the details, where the fix is. A direct dependency with an upgrade command also has Copy fix; a package another one pulls in has none, since the fix is an update of the package that pulls it in. Each lockfile says how many of its packages are vulnerable.
- **Open findings over time.** One line under the cloud, as wide as the stage: "Open findings · 30 days", the open vulnerable packages at each check as a step line in the accent with a soft glow, the ones to act on now as a dashed line in critical text under it, both scaled to the most in the range, from the first recorded day (or 30 days ago) to "now". On its right the number open now (Space Grotesk 300, 24 px) and how it moved ("+1 finding", "no change"). With nothing recorded: "Open findings are recorded at every check from now on." The levels themselves are not drawn; the overview's "Threat over time" (§16.4) draws the same line for all projects, with the levels as a strip under it. The points come from the same history:
  - **Where the points come from.** After every check the backend works out each checked project's level from its open findings and risks, as the gauge does but without the news, and keeps a point whenever the level or the counts change (at most 2,000 per project, for 400 days, in the app's state). The event log keeps too little to work out older levels, so the history starts with the first check after this was added.
- **Security posture.** A full-width band above the prompt: "Security posture" (Space Grotesk 500, 17 px) and the three columns of §16.17 for this project.
- **Prompt for your agent.** The last full-width band: the Markdown prompt that asks a coding agent to fix the project, in a scrollable monospace block (at most 320 px tall, selectable), written by the backend (`agent_prompt`). The header says what it covers ("Covers 3 vulnerable packages and 1 other risk."), a toggle picks Urgent (packages to act on now, other risks rated critical or high; the default) or Everything open, and "Copy prompt" is the primary button. With nothing to fix: "Nothing urgent to fix in <project>. Choose Everything open to include the rest.", and the button is disabled.
- **By depth.** One bar per ring with its package count and how many are vulnerable.
- **Where the chain comes from.** The backend keeps, for every installed package, the shortest chain of packages that pulls it in, from the lockfile's dependency graph (npm, yarn, pnpm, bun, Cargo, uv, Poetry, PDM, NuGet). Formats without a graph give no chain: their packages count as indirect, and their findings get no line.

### 16.15 Situation room

A screen for a second monitor: the whole situation as one instrument, not a grid of panels. The rail reaches it with **Situation room** (radar icon, ⌘5); like the overview it always shows every project and has no project menu.

- **One surface.** The screen is a single glass sheet (radius 18 px, one edge) with 16 px around it. Its parts are divided only by 1 px hairlines (`--line-soft`), never by panels of their own. The one glow of the screen (the accent at 8 %) sits behind the globe and runs on under the summary and the stream.
- The project detail (§16.13) is built the same way, with the dependency helix as its stage and the project's findings down the right edge.
- **Stage** (grows with the window): the exposure globe (§16.5) fills it edge to edge, with its legend along the bottom.
  - **Readout,** drawn over the globe's top-left corner with no background: "Threat level · all projects" (section label), the level word in Space Grotesk 300 at 44 px in its gauge colour with a soft glow of that colour, and its reason under it. Below, the open findings by severity (in the severity text colour), each opening the Board filtered to it, and then the posture numbers of §16.17, all laid out as on the project detail (§16.13): on a stage from 680 px wide they stand in one column on the same left edge as the level, 26 px (20 px on a stage up to 680 px high), each with its label beside it in 13 px, and the globe keeps clear of the column; on a narrower stage they are rows of numbers (Space Grotesk 300, 28 px) with their labels, divided by hairlines, drawn over the globe. Then the Light up toggle (Vulnerable · Act now · New since seen) and, with a project in focus, "Open <project>". Only these controls take the pointer; the rest of the readout lets drags through to the globe. "All projects" moves to the bottom-left, above the legend.
  - The two callout cards stay at the right edge of the stage, as on the overview.
- **Your endpoints** (§16.19), when any is watched: triangles on the same ring as the services and before them, coloured as their dots, with their names placed the same way. A faint line in that colour runs to the project each belongs to while the project faces you, and grows stronger when you point at either end. Pointing at one says how it is doing and whose it is, clicking opens it, and each is a button in the globe's keyboard list, which also turns its project to the front. With a project in focus only its own are shown. The legend adds "Your endpoint". The overview's globe shows them too.
- **Services** (§16.18), when any is watched: diamonds on a faint dashed ring at 1.1 times the globe's radius, in the order they were added, the first at the top. They stand along its left side, up to 20° apart and spread over at most 100°, because the callout cards cover the right. The ring does not turn with the globe, so a problem never goes out of sight; it grows with the zoom. Colours as the dots of §16.18, hollow when the state is unknown. Names stand outside the ring, or inside it, below or above without room, muted while operational; a problem adds the page's words under the name when they fit outside. Pointing at one shows its state and affected parts, clicking opens its status page, and each is a button in the globe's keyboard list. Lines run to the projects it is connected to, as for endpoints; with a project in focus only its own services are shown. The legend adds "Service". The overview's map does not show them.
- **Live intel** (right, 300–400 px): "Live intel" with the pulsing live dot, "n reports about your code" and Open stream. Then the relevant reports, at most 40, under sticky band labels (Act now, Today, This week, FYI). Each report is a row, not a card: no background or border of its own, a hairline under it, and a 2 px left bar in critical for Act now and in high for Today. New ones arrive as in §16.11. With none: "No report concerns your code right now."
- **Daily summary** (bottom of the stage, full stage width): the daily summary without its panel, its headline (Space Grotesk 400, 17 px, up to 34 ch) beside its points, which flow into columns of at least 230 px. Left out when summaries are turned off.
- The layout follows the width the screen gets, not the window: under 1,100 px the stage, the summary and the stream stack, and the stream scrolls within 520 px; under 900 px the summary's headline sits above its points. The level word shrinks with the stage (to 30 px), and so do the numbers when they are in rows (to 22 px). On a stage under 780 px the top callout gives way to the readout, and under 540 px both do.

### 16.16 Software

Third-party software and platforms, tracked by the user. Each belongs to a project, with the project's own version, and its risks are findings of that project. Software that is not connected to a project yet has the folder "Your software" (id `your-software`), like "This computer".

- **Project settings › Software.** "Software" and its hint. "Track software": a search field (placeholder "1Password, Docker, Kubernetes…") with Track. While typing, a list of up to six catalog matches, each "Name [kind]" and "Track Name"; when no entry matches exactly, a last row "Not in the catalog? …" with "Track “query” by name". Enter tracks the exact or only match, else by name. Then the tracked list: each row shows the name and kind badge; "Watching news, CISA and vendor feed · 8.10.30 on this computer · named in the project's files" (hint); a status line with a dot (red: "2 known vulnerabilities in 8.10.30"; amber: support ending, a newer release, or a lookup error; green: "No known vulnerability in 8.10.30"; off: "Set a version to check it for vulnerabilities"); a mono version field (placeholder: the version found) saved on Enter or leaving it; and an × to stop tracking, which asks first. Then the suggestions, those named in the project's files first, each with Track and Don’t suggest. Last, while any software has no project, "Connect to a project": each with its status, Connect… (a dialog with one checkbox per project) and × to stop tracking. The NVD switch is under Settings › Checks & alerts, off by default.
- **Overview.** In the right column above the daily summary, a "Your software" panel while anything is tracked: "n products tracked · n suggestions". Its body lists at most five products that need a look (vulnerable first, then out of support, then behind), each a dot, the name with its version in mono, the status and its project as a link to that project's software; else "Nothing to update in the software you track." Below, "Connect to a project" as in the project settings, while anything has no project.
- **Intel.** Reports about tracked software carry the tag "you use <name>", or "you use <name> · affected version" when the version is affected, and are ranked as in §9: exploited and affected Act now, exploited in a product you use or naming a CVE that affects it Today, merely naming it This week.
- **Board.** Its risks are of kind "Software" (vulnerabilities, newer releases) and End of life.

### 16.17 Security posture

Numbers on how open to attack the projects are and how fast that gets closed (README "Security posture"). On the overview it is a panel after Threat over time (both modes), for all projects, with a table by project when there are several; on a project's detail it is a band above the prompt (§16.13). Three columns divided by hairlines, stacked under 1,100 px of workspace:

- **Exposure.** A big number (Space Grotesk 300, 34 px, the accent with its glow; critical text from 10 %) for the chance that one open finding is exploited in the next 30 days, with "chance that one of 3 open findings is exploited in the next 30 days (EPSS) · most likely lodash 4.17.20 at 12%", or "—" and "No open finding has an EPSS score". Then one row per tier with a target: "Act now within 7 days · 1 of 2 past target · oldest lodash 4.17.20, open 10 days", or "none open". A row with something past target, an exploited package or an install script gets a 2 px high-colour left edge and its value in high text. Then "Exploited in attacks": each package with "21 days exposed", or "Nothing installed is on CISA's list of exploited vulnerabilities." Then "Time to fix · 90 days": per tier "median 4 days" with "3 fixes, 2 on time", or "No fix recorded yet." Last, "Ages count from <day>, when the app began to keep them."
- **Supply chain.** The number of installed packages with "installed packages · 20 direct, 100 pulled in by others, 30 for development only · npm, PyPI". Rows: Run code when installed, GitHub Actions, Can publish your direct npm dependencies ("14 accounts" · "of 10 dependencies whose publisher is known"), Rest on a single account (a share), Published with provenance (a share), Behind the latest releases ("6.5 years" · "9 of 18 direct dependencies behind, added up"). Without publisher data: "Who publishes your npm dependencies is not known yet. It is looked up with package health." Then the five furthest behind: "express 4.17.1 → 5.1.0 · 2.4 years".
- **Coverage.** The share of installed packages checked (high text when under 100 %), "of 123 installed packages checked against the vulnerability databases · oldest check <day>". Then what could not be read, in high text (failed projects, unreadable lockfiles, files not read), and "Not looked at": a dotted list of what the app does not see.
- **Over the stage.** The project detail (§16.13) and the situation room (§16.15) show the key numbers under the threat readout, so they are in view without scrolling: a hairline, then four numbers in the style of the severity counts (Space Grotesk 300, 18–22 px, labels in 11 px capitals): Exploit chance (critical text from 10 %), Exploited (critical text above 0), Past target (high text above 0) and Checked (high text under 100 %). Each says in full what it counts when pointed at and to screen readers. On the project detail and, on a wide stage, the situation room they continue the column of the severity counts (§16.13), and a "Details" link scrolls to the posture band (at once with Reduce Motion).
- **By project** (overview, two or more projects): a table with Project, Past target ("1 of 2"), Exploited ("1, 21 days"), Chance, Packages, Install scripts, Behind, Checked. "—" where there is nothing.

### 16.18 Services

Status pages of services the user relies on (README "Services"). They are kept apart from findings: no effect on the threat level, the counters or the LIVE mark.

- **Dots.** Accent: operational. Amber: a minor problem or maintenance. Red: a major or critical outage. Hollow: the page can't be read, "Status unknown: timed out. Last read 2 hours ago". The words beside the dot are the page's own. UptimeRobot pages are summed up from their monitors, coloured as the page does: amber "1 of 8 monitors down", red "All monitors down", hollow "Not monitored right now" when all are paused; the monitors that are down are the affected parts.
- **Status bar.** One entry after the sources, on every screen, while any service is watched: "4 services operational", "GitHub: Partially Degraded Service", "npm and 1 more have problems" (worst first) or "1 of 4 services unknown". It opens Settings › Services.
- **Situation room.** A ring of diamonds round the globe, with lines to their projects (§16.15).
- **Overview, Projects.** A "Services" panel in the right column above "Your software": "3 of 4 services operational" and Manage. Services with a problem come first, worst first: dot, name (opens the status page) and state, then "Used by storefront, billing-api", "Affected: Actions, Webhooks and 2 more" and up to three open incidents, each a link with its phase and age. Working services follow as one wrapping line of dots and names. Hidden while none is watched.
- **Settings › Services.** An address field with Add service, the watched services (name, address, its projects or "No project", state, Projects…, × which asks first), and common services as one-click buttons. Projects… opens a dialog with one checkbox per project; none is fine.
- **Project settings › Services.** The same field and common services, which add to this project; its services, each with "Also used by …" and Disconnect; "Watched already" with one button per service it is not connected to; and Manage all services, which opens Settings › Services. A disconnected service stays watched.

### 16.19 Your endpoints

The user's own websites and APIs (README "Your endpoints"). Each belongs to a project; what its setup gives away is a risk of kind "Endpoints" on the board, while being down is not a finding and leaves the threat level alone.

- **Dots.** Accent: "Up · 120 ms". Amber: a failed request that is not an outage yet, or "Up, but its certificate ends in 5 days" (under 21 days). Red: "Down for 2 hours: answered with status 503". Hollow: "Not checked yet".
- **Status bar.** One entry before the services while any is watched: "3 endpoints up", "docs needs a look", "api is down" or "2 of 3 endpoints down". It opens the endpoints of the project whose endpoint is worst.
- **Overview, Projects.** A "Your endpoints" panel in the right column above Services, worst first, each with its project as a link to that project's endpoints. Hidden while none is watched.
- **Globe.** Triangles round the exposure globe, on the overview's map and in the situation room (§16.15).
- **Project settings › Endpoints.** Address, expected status and text, a required checkbox "This address is mine, or I may check it", and Watch this address. Then the project's watched addresses (name, address, state, × which asks first).

### 16.20 Attack paths

"Possible attack paths" (README "Attack paths") is the first panel of the overview's right column, and a band above the posture on a project's detail. Hidden while there is none. The header always says that the links are inferred, not proven. Each path has a severity chip and a title, then its steps down a line of dots in the severity's colour, from what anyone can reach to what they would get; a step that is a finding is a link to its sheet. Last, "Breaks it" with the one fix. Three are shown, then "Show all 5 paths".

### 16.21 Project settings

Everything that belongs to one project, on a screen of its own laid out as Settings (§16.8). It opens from the project's page, the project menu, and the links of the overview's software and endpoints panels. It has no button in the rail; Overview stays marked. The title bar's project switch changes the project and keeps the section. With all projects in view it asks which one to show.

- **Section list.** "Open <project>" over a hairline, then General, Checks, Software, Services and Endpoints, the last three with how many there are (muted).
- **General.** Name (empty brings back the folder's or repository's own), Importance (Critical · Normal · Low), the folder or repository with its last scan and Show in Finder or Open on GitHub, the two report exports, and "Remove <project>…", which asks first.
- **Checks.** One row per check a project can switch, each with a select: "General setting (on)", On, Off. A row says why it finds nothing when it is on but can't run.
- **Software, Services, Endpoints.** §16.16, §16.18 and §16.19.
- **On the project's page** (§16.13), a band of three columns above the posture: the project's software, services and endpoints, each with its dot and state, and Manage, which opens that section.
- **Add a project.** A dialog, from the overview's tile, the project menu and the first run: Choose folder…, or a GitHub repository by name with an optional branch or from the user's own, with a link to the sign-in under Settings › GitHub.

### 16.14 Open questions

- **Glass on Windows and Linux.** The blur relies on the webview supporting `backdrop-filter`. Where it is not supported, use the solid fallback `#0D171B`.
- **Overview as the start view.** People who live in the table may want the Board as the default; that could be a setting.
