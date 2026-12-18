// The 3D overview of all projects (DESIGN_SPEC.md §17): projects stand in the centre, threats are pinned
// around them on rings by urgency, with curves on the floor to every project they hit.
import { useMemo, useState } from "react";
import type { Folder, PackageRow, Service, Severity, Snapshot } from "./api";
import { IntelSheet, PackageSheet } from "./Board";
import { floorCurve, polar, projector, useOrbit } from "./floor3d";
import { BAND_LABEL, buildIntel, serviceMentions, threatLevel, type Band, type IntelItem, type Threat } from "./intel";
import { ExternalLink, Icon, SEVERITY, ago, fixCommand, plural, short, useCopy } from "./ui";

type Kind = "deps" | "news" | "providers";
type Level = Threat["level"];

interface MapThreat {
  id: string;
  kind: Kind;
  band: Exclude<Band, "fyi">;
  severity: Severity;
  title: string;
  label: string;
  source: string;
  published: number;
  folders: string[];
  item?: IntelItem;
  services?: Service[];
}

const W = 1000;
const H = 760;
const CX = 500;
const CY = 440;
const RING: Record<MapThreat["band"], number> = { act: 250, today: 335, week: 418 };
const BAND_COLOR: Record<MapThreat["band"], string> = { act: "#FF5C5C", today: "#FF9A3D", week: "#F2CC47" };
const BAND_INK: Record<MapThreat["band"], string> = { act: "#1A0505", today: "#1A0D02", week: "#1A1502" };
const SECTORS: { kind: Kind; start: number; label: string }[] = [
  { kind: "deps", start: -60, label: "Your dependencies" },
  { kind: "news", start: 60, label: "News & reports" },
  { kind: "providers", start: 180, label: "Providers" },
];
const PIN_HEIGHT: Record<Severity, number> = { critical: 175, high: 125, moderate: 86, low: 56, unknown: 70 };
const LETTER: Record<Severity, string> = { critical: "C", high: "H", moderate: "M", low: "L", unknown: "?" };
const LEVEL_COLOR: Record<Level, string> = { severe: "#FF5C5C", elevated: "#FF9A3D", guarded: "#F2CC47", clear: "#3EE6B0" };
const RANK: Record<MapThreat["band"], number> = { act: 0, today: 1, week: 2 };
const PER_SECTOR = 12;
const HOME = 165; // turned so "Your dependencies" faces the viewer

function threatsOf(board: Snapshot): MapThreat[] {
  const known = new Set(board.folders.map((f) => f.id));
  const out: MapThreat[] = [];
  for (const i of buildIntel(board, null)) {
    if (i.band === "fyi") continue;
    let folders = [...new Set([...i.rows.map((r) => r.folderId), ...i.folders])].filter((f) => known.has(f));
    if (!folders.length) folders = [...new Set(serviceMentions(`${i.title} ${i.summary}`, board.services).map((s) => s.folderId))];
    if (!folders.length) continue;
    out.push({
      id: i.id,
      kind: i.rows.length ? "deps" : "news",
      band: i.band,
      severity: i.severity && i.severity !== "unknown" ? i.severity : i.band === "act" ? "critical" : i.band === "today" ? "high" : "moderate",
      title: i.title,
      label: i.cves[0] ?? i.rows[0]?.name ?? (i.title.length > 24 ? `${i.title.slice(0, 22).trimEnd()}…` : i.title),
      source: i.source,
      published: i.published,
      folders,
      item: i,
    });
  }
  // One threat per troubled provider, however many projects use it.
  const byService = new Map<string, Service[]>();
  for (const s of board.services) {
    if (s.hidden || !(s.health?.state === "incident" || s.health?.state === "degraded")) continue;
    byService.set(s.id, [...(byService.get(s.id) ?? []), s]);
  }
  for (const [id, list] of byService) {
    const h = list[0].health!;
    const major = h.incidents.some((i) => i.impact === "major" || i.impact === "critical");
    out.push({
      id: `svc:${id}`,
      kind: "providers",
      band: h.state === "incident" ? (major ? "act" : "today") : "week",
      severity: h.state === "incident" ? (major ? "critical" : "high") : "moderate",
      title: h.incidents[0]?.name || `${list[0].name}: ${h.description || "degraded"}`,
      label: list[0].name,
      source: "Status page",
      published: h.incidents[0]?.started ? Date.parse(h.incidents[0].started) / 1000 : h.checked,
      folders: list.map((s) => s.folderId),
      services: list,
    });
  }
  return out.sort((a, b) => RANK[a.band] - RANK[b.band] || b.published - a.published);
}

export function ThreatMap(props: { board: Snapshot; scope: string | null; onScope: (id: string | null) => void }) {
  const { board } = props;
  const all = useMemo(() => threatsOf(board), [board]);
  const [filter, setFilter] = useState<"all" | "act" | "today">("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ kind: "intel"; item: IntelItem } | { kind: "package"; row: PackageRow } | null>(null);
  const orbit = useOrbit(HOME);
  const copy = useCopy();

  const threats = all.filter((t) => filter === "all" || t.band === filter);
  const focus = props.scope;
  const current = threats.find((t) => t.id === selected) ?? threats.find((t) => !focus || t.folders.includes(focus)) ?? null;

  const projects = board.folders.map((f) => {
    const rows = board.packages.filter((p) => p.folderId === f.id && p.tier !== "dismissed");
    const services = board.services.filter((s) => s.folderId === f.id);
    const mine = all.filter((t) => t.folders.includes(f.id));
    const level = threatLevel(rows, services, mine.flatMap((t) => (t.item ? [t.item] : []))).level;
    const downs = mine.filter((t) => t.kind === "providers" && t.band === "act").length;
    return { f, open: rows.length, level: downs && level === "clear" ? "elevated" : level, act: mine.filter((t) => t.band === "act").length, total: mine.length };
  });

  // Floor positions: projects in a small circle, threats spread through their sector on their ring.
  const home = new Map<string, [number, number]>();
  projects.forEach((p, i) => home.set(p.f.id, projects.length === 1 ? [0, 0] : polar((360 / projects.length) * i + 45, 105)));
  const placed: { t: MapThreat; at: [number, number] }[] = [];
  const overflow: { kind: Kind; n: number }[] = [];
  for (const s of SECTORS) {
    const list = threats.filter((t) => t.kind === s.kind);
    const shown = list.slice(0, PER_SECTOR);
    if (list.length > shown.length) overflow.push({ kind: s.kind, n: list.length - shown.length });
    shown.forEach((t, i) => {
      const deg = s.start + 12 + (shown.length === 1 ? 48 : (96 * i) / (shown.length - 1));
      placed.push({ t, at: polar(deg, RING[t.band] - 22 + (i % 3) * 16) });
    });
  }

  const proj = projector(orbit.angle, CX, CY);
  const pct = (x: number, y: number) => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });
  const dim = (folders: string[]) => !!focus && !folders.includes(focus);
  const lit = (t: MapThreat) => t.id === current?.id || (!!focus && t.folders.includes(focus));

  // Columns and pins are drawn back to front together.
  const drawn = [
    ...projects.map((p) => {
      const at = home.get(p.f.id)!;
      const [bx, by] = proj(...at);
      const h = 30 + Math.min(p.open, 12) * 11;
      const [, ty] = proj(...at, h);
      return { depth: by, kind: "project" as const, p, bx, by, ty };
    }),
    ...placed.map(({ t, at }) => {
      const [bx, by] = proj(...at);
      const [tx, ty] = proj(...at, PIN_HEIGHT[t.severity]);
      return { depth: by, kind: "threat" as const, t, at, bx, by, tx, ty };
    }),
  ].sort((a, b) => a.depth - b.depth);

  const pickProject = (id: string) => {
    props.onScope(focus === id ? null : id);
    setSelected(null);
  };
  const counts = { all: all.length, act: all.filter((t) => t.band === "act").length, today: all.filter((t) => t.band === "today").length };
  const name = (id: string) => board.folders.find((f) => f.id === id)?.name ?? "";

  return (
    <div className="radar-view">
      <section className="radar-panel map-panel" aria-labelledby="map-h">
        <div className="panel-head" style={{ border: 0, padding: "4px 8px 8px" }}>
          <h2 id="map-h">Threat map</h2>
          <span className="muted" style={{ fontSize: 12 }}>
            {plural(board.folders.length, "project")} · {plural(all.length, "open threat")}
          </span>
          <span className="spacer" />
          <div className="segmented small" role="group" aria-label="Show">
            {(["all", "act", "today"] as const).map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f === "all" ? "All" : BAND_LABEL[f]} {counts[f]}
              </button>
            ))}
          </div>
          <button className="icon-btn" aria-label="Rotate left" onClick={() => orbit.turnBy(-45)}>
            <Icon name="refresh" size={14} />
          </button>
          <button className="icon-btn" aria-label="Rotate right" onClick={() => orbit.turnBy(45)} style={{ transform: "scaleX(-1)" }}>
            <Icon name="refresh" size={14} />
          </button>
        </div>
        <div className="radar3d map3d" role="group" tabIndex={0} aria-label="Threat map of all projects. Arrow keys turn it." {...orbit.handlers}>
          <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
            {(
              [
                [RING.week, "#0F141B", "#1E2733"],
                [RING.today, "#10161E", "#222C38"],
                [RING.act, "#121A23", "#2A3442"],
              ] as const
            ).map(([r, fill, line]) => (
              <ellipse key={r} cx={CX} cy={CY} rx={r} ry={r * 0.42} fill={fill} stroke={line} />
            ))}
            <ellipse cx={CX} cy={CY} rx={RING.act} ry={RING.act * 0.42} fill="rgba(255,92,92,.05)" />
            {SECTORS.map((s) => {
              const [x1, y1] = proj(...polar(s.start, 140));
              const [x2, y2] = proj(...polar(s.start, RING.week));
              return <line key={s.kind} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#1A222D" />;
            })}
            {placed.map(({ t, at }) =>
              t.folders.map((f) => {
                const to = home.get(f);
                if (!to) return null;
                const on = lit(t);
                return (
                  <path
                    key={`${t.id}-${f}`}
                    d={floorCurve(proj, at, to)}
                    fill="none"
                    stroke={BAND_COLOR[t.band]}
                    strokeOpacity={on ? 0.9 : dim(t.folders) ? 0.08 : 0.28}
                    strokeWidth={on ? 2.5 : 1.2}
                    strokeDasharray={on ? undefined : "4 5"}
                  />
                );
              }),
            )}
            {drawn.map((d) =>
              d.kind === "project" ? (
                <g key={d.p.f.id} opacity={focus && focus !== d.p.f.id ? 0.45 : 1}>
                  <ellipse cx={d.bx} cy={d.by} rx={30} ry={30 * 0.42} fill={LEVEL_COLOR[d.p.level]} fillOpacity={0.15} />
                  <path
                    d={`M${d.bx - 21} ${d.by} L${d.bx - 21} ${d.ty} A21 ${21 * 0.42} 0 0 1 ${d.bx + 21} ${d.ty} L${d.bx + 21} ${d.by} A21 ${21 * 0.42} 0 0 1 ${d.bx - 21} ${d.by} Z`}
                    fill="#1B2430"
                    stroke={focus === d.p.f.id ? "#E7ECF2" : "#2A3442"}
                  />
                  <ellipse cx={d.bx} cy={d.ty} rx={21} ry={21 * 0.42} fill={LEVEL_COLOR[d.p.level]} />
                </g>
              ) : (
                <g key={d.t.id} opacity={dim(d.t.folders) ? 0.25 : 1}>
                  {d.t.band === "act" && <ellipse className="r3d-ripple" cx={d.bx} cy={d.by} rx={34} ry={34 * 0.42} fill="none" stroke={BAND_COLOR.act} strokeOpacity={0.7} />}
                  <ellipse cx={d.bx} cy={d.by} rx={14} ry={14 * 0.42} fill={BAND_COLOR[d.t.band]} fillOpacity={0.3} />
                  {d.t.band !== "week" && <line x1={d.bx} y1={d.by} x2={d.tx} y2={d.ty} stroke={BAND_COLOR[d.t.band]} strokeOpacity={0.22} strokeWidth={14} strokeLinecap="round" />}
                  <line x1={d.bx} y1={d.by} x2={d.tx} y2={d.ty} stroke={BAND_COLOR[d.t.band]} strokeWidth={3} />
                </g>
              ),
            )}
          </svg>
          {SECTORS.map((s) => {
            const [x, y] = proj(...polar(s.start + 60, RING.week + 34));
            const more = overflow.find((o) => o.kind === s.kind);
            return (
              <span key={s.kind} className="r3d-sector" style={pct(x, y)}>
                {s.label}
                {more ? ` · +${more.n} more` : ""}
              </span>
            );
          })}
          {(["act", "today", "week"] as const).map((b) => (
            <span key={b} className="r3d-ring-label" style={{ ...pct(CX - RING[b] * 0.8, CY + RING[b] * 0.42 * 0.6 - 14), color: BAND_COLOR[b] }}>
              {BAND_LABEL[b].toUpperCase()}
            </span>
          ))}
          {drawn.map((d) =>
            d.kind === "project" ? (
              <button
                key={d.p.f.id}
                className="map-project"
                style={pct(d.bx, d.ty - 22)}
                aria-pressed={focus === d.p.f.id}
                aria-label={`${d.p.f.name}, ${d.p.level}, ${plural(d.p.open, "open finding")}`}
                onClick={() => pickProject(d.p.f.id)}
              >
                {d.p.f.name} <span style={{ color: LEVEL_COLOR[d.p.level] }}>{d.p.open}</span>
              </button>
            ) : (
              <button
                key={d.t.id}
                className="map-pin"
                style={{ ...pct(d.tx, d.ty), opacity: dim(d.t.folders) ? 0.35 : 1 }}
                aria-pressed={current?.id === d.t.id}
                aria-label={`${d.t.title}, ${SEVERITY[d.t.severity]}, ${BAND_LABEL[d.t.band]}`}
                onClick={() => setSelected(d.t.id)}
              >
                <span className="diamond" style={{ background: BAND_COLOR[d.t.band], color: BAND_INK[d.t.band] }}>
                  <span>{LETTER[d.t.severity]}</span>
                </span>
                <span className="id mono">{d.t.label}</span>
              </button>
            ),
          )}
          {all.length === 0 && (
            <span className="map-quiet" style={pct(CX, CY + RING.today * 0.42 + 30)}>
              Nothing needs attention across {plural(board.folders.length, "project")}
            </span>
          )}
        </div>
        <div className="legend">
          {(["act", "today", "week"] as const).map((b) => (
            <span key={b}>
              <span className="legend-diamond" style={{ background: BAND_COLOR[b] }} /> {BAND_LABEL[b]}
            </span>
          ))}
          <span>Pin height: severity · column height: open findings · lines: projects hit</span>
          <span className="spacer" />
          <span>Drag to orbit</span>
        </div>
      </section>

      <div className="radar-side">
        {current && <ThreatCard t={current} board={board} onOpen={(item) => setSheet({ kind: "intel", item })} onCopy={copy} />}
        <section className="panel" aria-labelledby="mp-h">
          <div className="panel-head">
            <h2 id="mp-h">Projects</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              click one to show only its threats
            </span>
          </div>
          <div className="svc-list">
            {projects.map((p) => (
              <button key={p.f.id} aria-pressed={focus === p.f.id} onClick={() => pickProject(p.f.id)}>
                <span className="level-chip" style={{ background: LEVEL_COLOR[p.level] }} />
                <strong className="clip">{p.f.name}</strong>
                <span style={{ fontSize: 12, color: LEVEL_COLOR[p.level], textTransform: "capitalize" }}>{p.level}</span>
                <span className="what mono">
                  {p.act} act · {p.total} total
                </span>
              </button>
            ))}
          </div>
        </section>
        <section className="panel" aria-labelledby="mt-h">
          <div className="panel-head">
            <h2 id="mt-h">Threats</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              most urgent first
            </span>
          </div>
          <div className="svc-list" style={{ maxHeight: 340, overflow: "auto" }}>
            {threats.filter((t) => !focus || t.folders.includes(focus)).map((t) => (
              <button key={t.id} aria-pressed={current?.id === t.id} onClick={() => setSelected(t.id)}>
                <span className="sev-letter" style={{ background: BAND_COLOR[t.band], color: BAND_INK[t.band] }}>
                  {LETTER[t.severity]}
                </span>
                <span className="clip">{t.title}</span>
                <span className="what" style={{ whiteSpace: "nowrap" }}>
                  {t.folders.length > 1 ? `${t.folders.length} projects` : name(t.folders[0])} · {short(t.published)}
                </span>
              </button>
            ))}
            {threats.length === 0 && <p className="hint" style={{ padding: 8 }}>No threats in this filter.</p>}
          </div>
        </section>
      </div>

      {sheet?.kind === "intel" && (
        <IntelSheet
          item={sheet.item}
          board={board}
          onPackage={(key) => {
            const row = board.packages.find((p) => p.key === key);
            setSheet(row ? { kind: "package", row } : null);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === "package" && <PackageSheet row={sheet.row} board={board} onClose={() => setSheet(null)} />}
    </div>
  );
}

function ThreatCard(props: { t: MapThreat; board: Snapshot; onOpen: (item: IntelItem) => void; onCopy: (text: string) => void }) {
  const { t, board } = props;
  const folder = (id: string) => board.folders.find((f) => f.id === id) as Folder;
  const fix = t.item?.rows.length === 1 ? fixCommand(t.item.rows[0]) : null;
  const incident = t.services?.[0].health?.incidents[0];
  return (
    <section className="panel svc-card" data-state={t.band === "act" ? "incident" : t.band === "today" ? "degraded" : undefined} aria-label={t.title}>
      <div className="chips" style={{ alignItems: "center" }}>
        <span className="badge" data-band={t.band}>
          {BAND_LABEL[t.band]}
        </span>
        <span className="sev" data-level={t.severity}>
          {SEVERITY[t.severity]}
        </span>
        <span className="muted" style={{ fontSize: 12 }}>
          {t.source} · {ago(t.published)}
        </span>
      </div>
      <div className="stack tight">
        <h2 style={{ fontSize: 19, lineHeight: 1.25 }}>{t.title}</h2>
        <span className="mono muted" style={{ fontSize: 12 }}>
          {t.label}
          {incident?.stage ? ` · ${incident.stage}` : ""}
        </span>
      </div>
      <div className="stack tight">
        <span className="section-label">Hits {plural(t.folders.length, "project")}</span>
        <ul className="hit-list">
          {t.folders.map((id) => {
            const row = t.item?.rows.find((r) => r.folderId === id);
            const svc = t.services?.find((s) => s.folderId === id);
            return (
              <li key={id}>
                <strong>{folder(id)?.name}</strong>
                {row && (
                  <span className="mono muted clip" style={{ fontSize: 12 }}>
                    {row.name} {row.installs[0]?.version}
                    {row.fix ? ` → ${row.fix}` : ""}
                  </span>
                )}
                {svc && <span className="muted clip" style={{ fontSize: 12 }}>{svc.role || svc.name}</span>}
                <span className="spacer" />
                {row && (
                  <span style={{ fontSize: 12, color: row.importCount ? "var(--accent)" : "var(--muted)", whiteSpace: "nowrap" }}>
                    {row.importCount ? `imported in ${plural(row.importCount, "file")}` : row.direct ? "direct" : "transitive"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <div className="inline-form">
        {t.item && (
          <button className="btn primary" onClick={() => props.onOpen(t.item!)}>
            Open report
          </button>
        )}
        {fix && (
          <button className="btn" onClick={() => props.onCopy(fix)}>
            Copy fix
          </button>
        )}
        {incident?.url && (
          <ExternalLink href={incident.url} className="btn">
            Open status page <Icon name="external" size={14} />
          </ExternalLink>
        )}
        {!incident?.url && t.services?.[0].statusPage && (
          <ExternalLink href={t.services[0].statusPage} className="btn">
            Open status page <Icon name="external" size={14} />
          </ExternalLink>
        )}
      </div>
    </section>
  );
}
