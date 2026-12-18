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

---

## 16. Service radar (per project)

Artboards: **Service radar — per project** (`Radar`) and **Add service — sheet** (`AddService`). The header gets a **Board | Radar** view switch; the Radar tab carries a red or amber dot when a service on the current project has an incident or is degraded.

### 16.1 Purpose

The radar gives one picture of everything the project depends on outside its own code: SDKs and APIs it calls, where it runs, and how it is built and shipped. It marks which of those are having problems right now.

### 16.2 Layout

- Left: the radar, a square that scales with the window (max ~840 px). Right: the selected service's card, then the services list (flex 1 1 400px). Below ~1100 px the list moves under the radar.
- **Centre**: the project, an 80 px accent disc labelled with the project name.
- **Three rings**, inside out, with a small uppercase label on the left horizontal axis:
  1. **In code**: SDKs and APIs the code calls (Sentry, Stripe, Clerk, Resend, OpenAI…).
  2. **Runs on**: hosting, edge, data and queues (Vercel, Cloudflare, AWS, Supabase, Upstash…).
  3. **Builds & ships**: repo, CI, registries (GitHub, GitHub Actions, npm, Docker Hub…).
- **Sectors** by category, clockwise from 12 o'clock: Observability, Messaging & email, Payments & commerce, Data, Hosting & edge, Code & CI, Auth & identity, AI. Nodes in the same ring and sector spread evenly inside the sector, so their labels never collide.
- Faint crosshair lines and a slow radar sweep (8 s per turn, 16 % accent at the leading edge). Sweep and incident pings stop under reduced motion.

### 16.3 Node encoding

| Property | Encoding |
|---|---|
| Detected from the code | Circle |
| Added by the user | Rounded square (12 px radius) |
| Operational | 2 px accent ring |
| Degraded | 2 px orange ring, tinted fill, orange label |
| Incident / outage | 2 px red ring, tinted fill, red bold label, ping animation |
| Not monitored (no status feed or check URL) | 2 px dashed grey ring, muted label |
| Selected | 2 px light outline at 4 px offset |

The node shows a two-letter monogram (no third-party logos), with its name below it. Every node is a `<button>` whose label reads like "Cloudflare, incident, detected". A legend under the radar explains shape and colour.

### 16.4 Selected-service card

Header: monogram, name, "{category} · {ring} · detected | added by you", status badge (OPERATIONAL / DEGRADED / INCIDENT / NOT MONITORED). If there is an active incident, a tinted box shows the incident title, its stage (investigating / identified / monitoring), when it started, the affected components, and "From the provider's status page". Then facts: **Found in** (evidence files), **You use** (role text), **Security** (count of news items and advisories from the last 30 days that mention the service, linking to the filtered stream), **Last checked**. Actions: Open status page · Edit · Remove (detected services are hidden, not deleted, and come back with "Show hidden").

### 16.5 Services list

Ordered by incident, then degraded, then not monitored, then operational. Operational services collapse into a single summary row. **+ Add service** opens the sheet.

### 16.6 Auto-detection

Detection runs as part of the folder scan, reads only files inside the folder, and records each piece of evidence (file path):

| Signal | Examples |
|---|---|
| Installed packages | `@sentry/*`, `sentry-sdk` → Sentry; `stripe` → Stripe; `@clerk/*` → Clerk; `@supabase/*` → Supabase; `@upstash/*` → Upstash; `openai` → OpenAI; `@anthropic-ai/sdk`, `anthropic` → Anthropic; `@vercel/*` → Vercel; `wrangler`, `@cloudflare/*` → Cloudflare; `firebase` → Firebase; `aws-sdk`, `@aws-sdk/*`, `boto3` → AWS |
| Config files | `vercel.json` → Vercel; `wrangler.toml/json/jsonc` → Cloudflare; `netlify.toml` → Netlify; `fly.toml` → Fly.io; `render.yaml` → Render; `railway.json` → Railway; `firebase.json` → Firebase; `supabase/config.toml` → Supabase; `sentry.properties`, `sentry.*.config.*` → Sentry; `.github/workflows/*` → GitHub Actions; `.gitlab-ci.yml` → GitLab CI; `.circleci/config.yml` → CircleCI; `Dockerfile` → Docker Hub (when a base image has no registry host) |
| Lockfiles | npm/pnpm/yarn/bun lockfile → npm registry; `Cargo.lock` → crates.io; Python lockfiles → PyPI |
| Git remote | `.git/config` remote host → GitHub, GitLab or Bitbucket |
| Example env files only | variable names in `.env.example` / `.env.sample` (e.g. `SENTRY_DSN`, `STRIPE_SECRET_KEY`). Real `.env` files are never read. |

### 16.7 Add / edit service sheet

- Left: search over the built-in catalog, with category filter pills. Results show the monogram, name, category and whether a status feed is available. The last result is always "Add "{query}" as a custom service". Under the results: "Already on the radar from your code: …".
- Right: **What it does for this project** (free text), **Ring** (three radio cards), **Watch for issues**: the catalog's status page is used automatically; custom services can enter a Statuspage URL. Then **Also check this URL** (optional HTTP health check, every 5 min; anything other than 2xx counts as degraded, and no response as an outage). The last option is the checkbox "Count news and advisories that mention {name} as relevant".
- Footer: Cancel · **Add to radar** (primary). Editing uses the same sheet titled "Edit {name}", plus Remove.

### 16.8 Health monitoring

- Statuspage-compatible providers: `GET {page}/api/v2/summary.json` every 5 minutes. `status.indicator` none → operational; minor → degraded; major or critical → incident. Unresolved `incidents[]` give the incident title, stage, start time, components and link.
- Custom health check URL: `GET` with a 10 s timeout. A 2xx response is operational, any other status is degraded, and a timeout or connection error is an outage.
- Polling runs separately from the vulnerability check, so a slow status page never delays a scan.
- A newly started incident on any project's service triggers a desktop notification (when notifications are on) and adds the Radar tab dot.
- Failed polls (the status page itself unreachable) show "Status unknown · last known {state} {time}"; they are never shown as operational.

### 16.9 3D view

A second way to see the same radar, switched with a **2D | 3D** control in the radar's header. The choice is remembered per device. Everything else on the screen (service card, list, add sheet) is identical in both views.

- **Floor:** the three rings and eight sector spokes are drawn on a floor tilted toward the viewer (vertical scale 0.42, about 65° of tilt). Sector names sit just outside the outer ring and turn with the floor; ring names stay fixed at the front edge of each ring. The sweep runs on the floor.
- **Project:** a short accent-coloured column in the centre with the project name above it.
- **Services stand on stems.** Each node sits where it would in 2D, raised on a stem. The stem's height shows impact, so trouble literally sticks out:

  | State | Stem height (× an operational stem) | Stem | Extra |
  |---|---|---|---|
  | Incident | 3× | 4 px wide, red, soft glow | A ripple ring spreads on the floor at its foot |
  | Degraded | 1.8× | 4 px wide, orange, soft glow | — |
  | Operational | 1× (tall enough to show below the disc) | 2 px, green | — |
  | Not monitored | 0.75× | 2 px, dashed grey | — |

  The disc on top (38 px, slightly smaller than in 2D) keeps the 2D encoding (circle = detected, rounded square = added by you, same fills and borders) plus a drop shadow. A small tinted ellipse marks each stem's foot.
- **Depth:** nodes nearer the viewer draw on top of those behind them.
- **Orbit:** drag horizontally to turn the floor; the two rotate buttons turn it by 45°; double-click the floor to face north again (Observability at the back). The arrow keys turn it when the radar has focus. Only rotation around the vertical axis is allowed, the tilt stays fixed, so labels stay readable.
- **Motion:** with Reduce Motion on, there's no sweep, ripple or animated turning; the buttons jump straight to the new angle.
- **Implementation:** project each point yourself (rotate around the centre by the orbit angle, then multiply y by 0.42 and subtract `height × 0.91`) and draw the floor in one SVG with HTML buttons for the discs. This avoids CSS 3D transforms, keeps text sharp, and keeps hit areas exact.

## 17. Threat map (3D overview of all projects)

A third view next to **Board** and **Radar** in the header. It always shows every project; the project menu only decides which project is highlighted. It answers "what is coming at us, and which projects does it hit?" at a glance.

### 17.1 Layout
Same split as the radar: the map on the left (about 860 px wide, fluid), a side column on the right with the selected threat, a projects list and a threats list. The map uses the radar's 3D floor (§16.9): same tilt, projection, orbit controls and Reduce Motion rules.

### 17.2 Projects in the centre
- Each project is a column standing in a small circle around the centre (one project: dead centre).
- **Height** = open findings (dismissed ones excluded), from a short stub at zero to a capped maximum.
- **Top colour** = the project's threat level (§ Board summary): severe red, elevated orange, guarded yellow, clear green. A faint tinted ellipse marks its footprint.
- The label above the column gives the name and the open-findings count in the level colour.
- Clicking a column selects that project: its links and threats stay bright, everything else dims, and the project menu switches to it. Clicking it again clears that.

### 17.3 Threats on the floor
- **What counts as a threat:** every intel item ranked Act now, Today or This week for any project (§9), plus every service on any radar with an open incident or degraded status. FYI items are not drawn.
- **Rings by urgency:** Act now is the inner ring, Today the middle one, This week the outer one. Ring names stay fixed at the front edge, in the band colour.
- **Sectors by kind** (120° each): **Your dependencies** (advisories that match installed packages), **News & reports** (news, posts and advisories without a package match), **Providers** (service incidents from the radars). By default the floor is turned so Your dependencies faces the viewer.
- **Pins:** a diamond (32 px rounded square turned 45°) filled with the band colour, showing the severity letter C/H/M/L, on a stem in the same colour. Stem height follows severity (critical tallest, then high, medium, low). Act now and Today stems glow; Act now pins also send a ripple across the floor. Below the pin goes a short id (CVE, provider name or source) in mono.
- **Links:** a curve on the floor from each threat's foot to every project it hits, in the band colour. It is dashed and faint normally, and solid and bright for the selected threat or project.
- **Spreading:** within a sector, threats spread evenly by angle in order of publication, and nudge in or out a little within their ring so neighbours don't collide.

### 17.4 Side column
- **Selected threat card:** band badge, severity, source and age, title, the id, then **Hits N projects** with one row per project (installed → fixed version, or the service's role), and the actions **Open report** (opens the report detail sheet, §5) and **Copy fix** when there is a single command. A provider incident shows its incident name and stage instead, with **Open status page**.
- **Projects:** one row per project with its level colour, level name and `N act · N total`. Clicking a row equals clicking the column.
- **Threats:** most urgent first, with the severity letter chip, title, which projects (or "N projects") and age. Clicking a row selects the pin.
- **Filters** in the map header: All / Act now / Today, each with its count.

### 17.5 States
- **No projects:** the view is not offered; the first-run screen shows instead.
- **No threats:** the columns stand alone, and a quiet note on the floor says "Nothing needs attention across N projects".
- **Too many pins in one sector:** show the 12 most urgent per sector and a "+N more" label at the sector's outer edge that switches to the Board filtered to that kind.
