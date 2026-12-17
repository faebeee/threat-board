# Situation Board — design spec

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
- Tray/menu bar icon (optional, phase 2): dot coloured by threat level.
- Settings is a separate window (880×880, not resizable). Project setup and report detail are in-window sheets.

## 4. Main window layout

```
┌ header 52 ─────────────────────────────────────────────────────────────┐
│ [lights] ◎ Situation Board  [project ▾ path]  scan meta     ●LIVE [Rescan][⚙] │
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

One item per enabled source: dot + name + time since last successful poll. Dot states: accent = OK, amber = rate limited / retrying, red = failing (tooltip with the error), hollow grey = off. Right side: AI triage state and model ("AI triage · Claude Opus 5.5", "AI triage off", "AI triage · no API key"). Clicking any item opens Settings › Sources & triage.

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
