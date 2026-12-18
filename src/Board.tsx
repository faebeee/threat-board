import { useMemo, useState } from "react";
import { api, type Finding, type Folder, type PackageRow, type Severity, type Snapshot, type Tier } from "./api";
import { FixPanel } from "./Fix";
import { BAND_LABEL, buildIntel, otherSources, threatLevel, type Band, type IntelItem } from "./intel";
import { DailySummary } from "./Summary";
import { ChangesBar, ChangesSheet, Containers, ImageSheet, NewBadge, RiskSheet, Risks, changesFor, openRisks } from "./Threats";
import { Confirm, Dialog, ExternalLink, Icon, SEVERITY, SEV_SHORT, ago, fixCommand, mustRemove, plural, short, useCopy } from "./ui";

const TIERS: { id: Tier; label: string; hint: string }[] = [
  { id: "act", label: "Act now", hint: "Exploited, malicious, or critical in code you use" },
  { id: "used", label: "In your code", hint: "Packages you import or depend on directly" },
  { id: "indirect", label: "Indirect", hint: "Only needed by another dependency" },
  { id: "dev", label: "Dev only", hint: "Not part of what you ship, or only a maintenance notice" },
  { id: "dismissed", label: "Dismissed", hint: "Advisories you set aside, with your reason" },
];

const REASONS = ["Our code doesn't reach it", "Already mitigated", "Accepted risk", "Wrong match"];
const KPI: Severity[] = ["critical", "high", "moderate", "low"];
const BANDS: Band[] = ["act", "today", "week", "fyi"];

type Sheet = { kind: "package" | "risk" | "image"; key: string } | { kind: "intel"; id: string } | { kind: "changes" } | null;
type Tab = "packages" | "risks" | "images";

export function Board(props: { board: Snapshot; folder: Folder | null; query: string; onQuery: (q: string) => void }) {
  const { board, folder } = props;
  const [tier, setTier] = useState<Tier | "all">("all");
  const [severity, setSeverity] = useState<Severity | null>(null);
  const [query, setQuery] = useState("");
  const [onlyRelevant, setOnlyRelevant] = useState(true);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [tab, setTab] = useState<Tab>("packages");

  const scoped = board.packages.filter((p) => !folder || p.folderId === folder.id);
  const open = scoped.filter((p) => p.tier !== "dismissed");
  const services = board.services.filter((s) => !folder || s.folderId === folder.id);
  const intel = useMemo(() => buildIntel(board, folder), [board, folder]);
  const risks = board.risks.filter((r) => !folder || r.folderId === folder.id);
  const images = board.images.filter((i) => !folder || i.folderId === folder.id);
  const fresh = new Set(changesFor(board, folder?.id ?? null).new.map((c) => c.key));
  const threat = threatLevel(scoped, services, intel, risks);
  const count = (t: Tier | "all") => (t === "all" ? open.length : scoped.filter((p) => p.tier === t).length);

  const q = query.trim().toLowerCase();
  const rows = scoped.filter(
    (p) =>
      (tier === "all" ? p.tier !== "dismissed" : p.tier === tier) &&
      (!severity || p.severity === severity) &&
      (!q || p.name.toLowerCase().includes(q) || p.advisories.some((a) => `${a.id} ${a.cve} ${a.summary}`.toLowerCase().includes(q))),
  );

  const iq = props.query.trim().toLowerCase();
  const stream = intel.filter(
    (i) => (!onlyRelevant || i.relevant) && (!iq || `${i.title} ${i.summary} ${i.cves.join(" ")} ${i.tag} ${i.related.map((r) => r.title).join(" ")}`.toLowerCase().includes(iq)),
  );

  const top = open.find((p) => p.tier === "act") ?? open.find((p) => p.severity === "critical" || p.severity === "high");
  const topCmd = top && fixCommand(top);
  const copy = useCopy();
  const folders = folder ? [folder] : board.folders;
  const total = folders.reduce((n, f) => n + f.packageCount, 0);
  const unchecked = folders.reduce((n, f) => n + f.unchecked, 0);

  const sheetRow = sheet?.kind === "package" ? board.packages.find((p) => p.key === sheet.key) : undefined;
  const sheetIntel = sheet?.kind === "intel" ? intel.find((i) => i.id === sheet.id || i.related.some((r) => r.id === sheet.id)) : undefined;
  const sheetRisk = sheet?.kind === "risk" ? board.risks.find((r) => r.key === sheet.key) : undefined;
  const sheetImage = sheet?.kind === "image" ? board.images.find((i) => i.key === sheet.key) : undefined;

  /** Links of the daily summary: `package:<key>`, `risk:<key>`, `news:<id>` or `changes:` */
  const follow = (link: string) => {
    const at = link.indexOf(":");
    const [kind, rest] = [link.slice(0, at), link.slice(at + 1)];
    if (kind === "package" || kind === "risk") setSheet({ kind, key: rest });
    else if (kind === "news") setSheet({ kind: "intel", id: link });
    else if (kind === "changes") setSheet({ kind: "changes" });
  };

  return (
    <div className="board">
      {folder && <Coverage folder={folder} />}
      <section className="summary" aria-label="Summary">
        <div className="threat" data-level={threat.level} role="status">
          <Icon name="alert" size={28} />
          <div>
            <div className="section-label" style={{ color: "inherit" }}>
              Threat level
            </div>
            <div className="level">{threat.label}</div>
            <div className="why">{threat.why}</div>
          </div>
        </div>
        <div className="kpis" role="group" aria-label="Open findings by severity">
          {KPI.map((s) => (
            <button
              key={s}
              className="kpi"
              data-level={s}
              aria-pressed={severity === s}
              onClick={() => setSeverity(severity === s ? null : s)}
              title={`Show only ${SEVERITY[s].toLowerCase()} findings`}
            >
              <div className="k">{SEVERITY[s]}</div>
              <div className="v">{open.filter((p) => p.severity === s).length}</div>
            </button>
          ))}
        </div>
        <div className="top-action">
          <div className="what">
            <span className="section-label">{top ? "Top action" : "Coverage"}</span>
            {top ? (
              <span className="clip">
                <strong>{mustRemove(top) ? `Remove ${top.name}` : top.fix ? `Update ${top.name} to ${top.fix}` : `Review ${top.name}`}</strong>
                <span className="muted"> · {top.reason}</span>
              </span>
            ) : (
              <span>
                {total.toLocaleString("en")} packages checked{unchecked > 0 ? `, ${unchecked} still waiting` : ""}
              </span>
            )}
          </div>
          {top &&
            (topCmd ? (
              <button className="btn primary" onClick={() => copy(topCmd)} title={topCmd}>
                Copy fix
              </button>
            ) : (
              <button className="btn" onClick={() => setSheet({ kind: "package", key: top.key })}>
                Open
              </button>
            ))}
        </div>
      </section>

      <DailySummary board={board} onOpen={follow} />
      <ChangesBar board={board} folderId={folder?.id ?? null} onOpen={() => setSheet({ kind: "changes" })} />

      <div className="columns">
        <section className="panel exposure" aria-labelledby="exposure-h">
          <div className="panel-head">
            <h2 id="exposure-h">Exposure</h2>
            <div className="segmented small" role="tablist" aria-label="Kind of finding">
              <button role="tab" aria-selected={tab === "packages"} onClick={() => setTab("packages")} title={`${plural(open.length, "package")} with open advisories, out of ${total.toLocaleString("en")}`}>
                Vulnerabilities {open.length}
              </button>
              <button role="tab" aria-selected={tab === "risks"} onClick={() => setTab("risks")} title="Secrets, workflows, very new releases, end of life and install scripts">
                Other risks {openRisks(risks).length}
              </button>
              <button role="tab" aria-selected={tab === "images"} onClick={() => setTab("images")} title="Images in Dockerfiles, compose files and workflows">
                Containers {images.length}
              </button>
            </div>
            <span className="spacer" />
            <input type="search" placeholder={tab === "packages" ? "Find a package or CVE" : "Find"} aria-label={tab === "packages" ? "Find a package or CVE" : "Find"} value={query} onChange={(e) => setQuery(e.target.value)} style={{ height: 32, width: 220 }} />
          </div>
          {tab === "risks" && (
            <Risks board={board} risks={risks} query={query} showFolder={!folder} fresh={fresh} onOpen={(key) => setSheet({ kind: "risk", key })} />
          )}
          {tab === "images" && <Containers board={board} images={images} query={query} showFolder={!folder} onOpen={(key) => setSheet({ kind: "image", key })} />}
          {tab === "packages" && (
            <>
          <div className="panel-head" style={{ paddingTop: 8, paddingBottom: 8 }}>
            <div className="segmented small" role="tablist" aria-label="Relevance">
              <button role="tab" aria-selected={tier === "all"} onClick={() => setTier("all")}>
                All {count("all")}
              </button>
              {TIERS.filter((t) => t.id !== "dismissed" || count("dismissed") > 0).map((t) => (
                <button key={t.id} role="tab" aria-selected={tier === t.id} title={t.hint} onClick={() => setTier(t.id)}>
                  {t.label} {count(t.id)}
                </button>
              ))}
            </div>
            {severity && (
              <button className="pill" aria-pressed="true" onClick={() => setSeverity(null)}>
                {SEVERITY[severity]} only <Icon name="x" size={12} />
              </button>
            )}
          </div>
          <div className="panel-body tbl-wrap">
            {rows.length === 0 ? (
              <div className="empty-state">
                {scoped.length === 0 ? (
                  <>
                    <Icon name="check" size={28} color="var(--accent)" />
                    <strong style={{ color: "var(--text)" }}>No known vulnerabilities</strong>
                    <span>{total > 0 ? `All ${total.toLocaleString("en")} installed packages were checked.` : "No packages found yet."}</span>
                  </>
                ) : (
                  <span>Nothing matches. Clear the search or the filters.</span>
                )}
              </div>
            ) : (
              <table className="t">
                <thead>
                  <tr>
                    <th scope="col">Package</th>
                    <th scope="col">Installed → fix</th>
                    <th scope="col">Severity</th>
                    <th scope="col">Advisory</th>
                    <th scope="col">Path</th>
                    {!folder && <th scope="col">Project</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <PackageLine key={p.key} row={p} board={board} showFolder={!folder} fresh={fresh.has(p.key)} selected={sheet?.kind === "package" && sheet.key === p.key} onOpen={() => setSheet({ kind: "package", key: p.key })} />
                  ))}
                </tbody>
              </table>
            )}
          </div>
            </>
          )}
        </section>

        <section className="panel intel" aria-labelledby="intel-h">
          <div className="panel-head">
            <h2 id="intel-h">Live intel</h2>
            <span className="spacer" />
            <div className="segmented small" role="group" aria-label="Show">
              <button aria-pressed={onlyRelevant} onClick={() => setOnlyRelevant(true)}>
                Relevant
              </button>
              <button aria-pressed={!onlyRelevant} onClick={() => setOnlyRelevant(false)}>
                All
              </button>
            </div>
          </div>
          <div className="panel-head" style={{ paddingTop: 8, paddingBottom: 8 }}>
            <input type="search" placeholder="Search reports, CVEs, providers" aria-label="Search reports" value={props.query} onChange={(e) => props.onQuery(e.target.value)} style={{ height: 32, flex: 1 }} />
          </div>
          <div className="panel-body">
            {stream.length === 0 ? (
              <div className="empty-state">
                <span>{intel.length === 0 ? "No reports yet. They appear after the first check of your sources." : "No relevant reports right now."}</span>
                {onlyRelevant && intel.length > 0 && (
                  <button className="link-btn" onClick={() => setOnlyRelevant(false)}>
                    Show all {intel.length}
                  </button>
                )}
              </div>
            ) : (
              <div className="cards">
                {BANDS.map((b) => {
                  const items = stream.filter((i) => i.band === b).slice(0, b === "fyi" ? 60 : 200);
                  if (!items.length) return null;
                  return (
                    <div key={b} className="stack tight" role="group" aria-label={BAND_LABEL[b]}>
                      <div className="section-label" style={{ padding: "8px 4px 0" }}>
                        {BAND_LABEL[b]} · {stream.filter((i) => i.band === b).length}
                      </div>
                      {items.map((i) => (
                        <IntelCard key={i.id} item={i} onOpen={() => setSheet({ kind: "intel", id: i.id })} />
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {sheetRow && <PackageSheet row={sheetRow} board={board} onClose={() => setSheet(null)} />}
      {sheetRisk && <RiskSheet risk={sheetRisk} board={board} onClose={() => setSheet(null)} />}
      {sheetImage && <ImageSheet row={sheetImage} board={board} onClose={() => setSheet(null)} />}
      {sheet?.kind === "changes" && (
        <ChangesSheet board={board} folderId={folder?.id ?? null} onOpen={(c) => setSheet({ kind: c.risk ? "risk" : "package", key: c.key })} onClose={() => setSheet((s) => (s?.kind === "changes" ? null : s))} />
      )}
      {sheetIntel && (
        <IntelSheet
          item={sheetIntel}
          board={board}
          onPackage={(key) => setSheet({ kind: "package", key })}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}

function Coverage({ folder }: { folder: Folder }) {
  const gaps = folder.lockfiles.filter((l) => l.warning).length + folder.uncovered.length;
  if (!folder.error && gaps === 0) return null;
  return (
    <div className="banner" role="status" style={{ margin: 0 }}>
      {folder.error && <strong>{folder.error}. Showing the last successful scan.</strong>}
      {gaps > 0 && (
        <>
          <strong>{plural(gaps, "gap")} in coverage</strong>
          {folder.lockfiles
            .filter((l) => l.warning)
            .map((l) => (
              <span key={l.path}>
                <span className="mono">{l.path}</span>: {l.warning}
              </span>
            ))}
          {folder.uncovered.map((m) => (
            <span key={m}>
              <span className="mono">{m}</span> has no supported lockfile, so its dependencies are not checked
            </span>
          ))}
        </>
      )}
    </div>
  );
}

function PackageLine(props: { row: PackageRow; board: Snapshot; showFolder: boolean; fresh: boolean; selected: boolean; onOpen: () => void }) {
  const { row: p } = props;
  const open = p.advisories.filter((a) => !a.dismissed);
  const first = open[0] ?? p.advisories[0];
  const versions = [...new Set(p.installs.map((i) => i.version))];
  return (
    <tr
      data-tier={p.tier}
      aria-selected={props.selected}
      tabIndex={0}
      onClick={props.onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), props.onOpen())}
    >
      <th scope="row">
        <span className="mono">{p.name}</span> {props.fresh && <NewBadge />}
        <span className="sub">
          {p.ecosystem} · {p.installs[0]?.lockfile}
        </span>
      </th>
      <td className="mono" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
        <span className="ver-old">{versions.join(", ")}</span>
        {" → "}
        {mustRemove(p) ? <span style={{ color: "var(--crit-text)" }}>remove</span> : p.fix ? <span className="ver-new">{p.fix}</span> : <span className="muted">no fix</span>}
      </td>
      <td>
        <span className="sev" data-level={p.severity}>
          {SEV_SHORT[p.severity]}
          {first?.score ? ` ${first.score.toFixed(1)}` : ""}
        </span>
      </td>
      <td style={{ maxWidth: 280 }}>
        <span className="mono" style={{ fontSize: 12 }}>
          {first?.cve ?? first?.id}
        </span>
        {open.length > 1 && <span className="muted"> +{open.length - 1}</span>}
        <span className="sub clip" style={{ fontFamily: "var(--sans)" }}>
          {p.malware ? <span className="hot">{mustRemove(p) ? "Malicious package" : "Compromised by attackers"}</span> : p.exploited ? <span className="hot">Exploited in attacks · </span> : null}
          {!p.malware && first?.summary}
        </span>
      </td>
      <td>
        <span className={p.direct ? "path-direct" : "path-other"}>{p.dev ? "dev" : p.direct ? "direct" : "transitive"}</span>
        <span className="sub">{p.importCount > 0 ? `${plural(p.importCount, "import")}` : p.traceable ? "not imported" : ""}</span>
      </td>
      {props.showFolder && <td className="muted">{props.board.folders.find((f) => f.id === p.folderId)?.name}</td>}
    </tr>
  );
}

function IntelCard({ item, onOpen }: { item: IntelItem; onOpen: () => void }) {
  return (
    <button className="card" data-band={item.band} onClick={onOpen}>
      <span className="row">
        {item.band !== "fyi" && (
          <span className="badge" data-band={item.band}>
            {BAND_LABEL[item.band]}
          </span>
        )}
        {item.severity && item.severity !== "unknown" && (
          <span className="sev" data-level={item.severity}>
            {SEV_SHORT[item.severity]}
          </span>
        )}
        {item.exploited && <span className="sev" data-level="critical">KEV</span>}
        <span className="tag clip">{item.tag}</span>
        <span className="src">
          {item.source}
          {otherSources(item) > 0 && ` +${plural(otherSources(item), "source")}`} · {short(item.published)}
        </span>
      </span>
      <span className="title">{item.title}</span>
      {item.note && item.band !== "fyi" && <span className="note">{item.note}</span>}
    </button>
  );
}

export function IntelSheet(props: { item: IntelItem; board: Snapshot; onPackage: (key: string) => void; onClose: () => void }) {
  const { item } = props;
  const copy = useCopy();
  const row = item.rows[0];
  const cmd = row && fixCommand(row);
  return (
    <Dialog className="sheet-right" label={item.title} onClose={props.onClose}>
      <div className="sheet">
        <div className="sheet-head">
          <span className="badge" data-band={item.band}>
            {BAND_LABEL[item.band]}
          </span>
          {item.severity && item.severity !== "unknown" && (
            <span className="sev" data-level={item.severity}>
              {SEVERITY[item.severity]}
            </span>
          )}
          <span className="muted" style={{ fontSize: 12 }}>
            {item.source} · {ago(item.published)}
          </span>
          <span className="spacer" />
          <form method="dialog">
            <button className="icon-btn plain" aria-label="Close">
              <Icon name="close" />
            </button>
          </form>
        </div>
        <div className="sheet-body">
          <div className="stack tight">
            <h1>{item.title}</h1>
            <div className="chips">
              {item.cves.map((c) => (
                <span key={c} className="chip mono">
                  {c}
                </span>
              ))}
              {item.exploited && <span className="chip hot">Exploited in the wild · CISA KEV</span>}
            </div>
          </div>
          {item.summary && <p style={{ color: "var(--text-2)", whiteSpace: "pre-line" }}>{item.summary.length > 1200 ? `${item.summary.slice(0, 1200)}…` : item.summary}</p>}

          <section className="stack tight" aria-labelledby="why-h">
            <h2 id="why-h" className="section-label">
              Why this rating
            </h2>
            {item.evidence.length ? (
              <ul className="evidence">
                {item.evidence.map((e, i) => (
                  <li key={i}>
                    <Icon name={e.kind === "ok" ? "check" : e.kind === "no" ? "x" : "alert"} color={e.kind === "ok" ? "var(--accent)" : e.kind === "no" ? "var(--muted)" : "var(--med)"} />
                    <span>{e.text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Nothing in this report matches a package or a service in {props.board.folders.length > 1 ? "your projects" : "this project"}.</p>
            )}
          </section>

          {item.related.length > 0 && (
            <section className="stack tight" aria-labelledby="related-h">
              <h2 id="related-h" className="section-label">
                Related reports
              </h2>
              <ul className="stack tight">
                {item.related.map((r) => (
                  <li key={r.id}>
                    <ExternalLink href={r.url}>{r.title}</ExternalLink>{" "}
                    <span className="muted" style={{ fontSize: 12 }}>
                      {r.source} · {ago(r.published)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {row && (
            <section className="stack tight" aria-labelledby="fix-h">
              <h2 id="fix-h" className="section-label">
                Fix
              </h2>
              <p>{mustRemove(row) ? `Remove ${row.name} and rotate any secrets it could read.` : row.fix ? `Update ${row.name} to ${row.fix} or later.` : "No fixed version has been published yet."}</p>
              {cmd && (
                <div className="cmd">
                  <code>{cmd}</code>
                  <button className="btn small" onClick={() => copy(cmd)}>
                    Copy
                  </button>
                </div>
              )}
              {item.rows.map((r) => (
                <button key={r.key} className="link-btn" onClick={() => props.onPackage(r.key)}>
                  Open {r.name} in {props.board.folders.find((f) => f.id === r.folderId)?.name}
                </button>
              ))}
            </section>
          )}
        </div>
        <div className="sheet-foot">
          {item.url && (
            <ExternalLink href={item.url} className="btn">
              Open source <Icon name="external" size={14} />
            </ExternalLink>
          )}
          <span className="spacer" />
          <form method="dialog">
            <button className="btn">Close</button>
          </form>
        </div>
      </div>
    </Dialog>
  );
}

export function PackageSheet({ row, board, onClose }: { row: PackageRow; board: Snapshot; onClose: () => void }) {
  const folder = board.folders.find((f) => f.id === row.folderId)!;
  const versions = [...new Set(row.installs.map((i) => i.version))];
  const lockfiles = [...new Set(row.installs.map((i) => i.lockfile))];
  const open = row.advisories.filter((a) => !a.dismissed);
  const dismissed = row.advisories.filter((a) => a.dismissed);
  const [removing, setRemoving] = useState(false);
  return (
    <Dialog className="sheet-right" label={row.name} onClose={onClose}>
      <div className="sheet">
        <div className="sheet-head">
          {row.tier !== "dismissed" && (
            <span className="badge" data-band={row.tier === "act" ? "act" : row.severity === "critical" || row.severity === "high" ? "today" : "week"}>
              {TIERS.find((t) => t.id === row.tier)?.label}
            </span>
          )}
          <span className="sev" data-level={row.severity}>
            {row.malware ? "Malware" : SEVERITY[row.severity]}
          </span>
          <span className="muted" style={{ fontSize: 12 }}>
            {folder?.name}
          </span>
          <span className="spacer" />
          <form method="dialog">
            <button className="icon-btn plain" aria-label="Close">
              <Icon name="close" />
            </button>
          </form>
        </div>
        <div className="sheet-body">
          <div className="stack tight">
            <h1 className="mono" style={{ fontFamily: "var(--mono)", fontSize: 20 }}>
              {row.name}
            </h1>
            <p style={{ color: "var(--text-2)" }}>{row.reason}.</p>
          </div>
          <dl className="facts">
            <dt>Installed</dt>
            <dd>
              <span className="mono">{versions.join(", ")}</span> <span className="muted">in {lockfiles.join(", ")}</span>
            </dd>
            <dt>Fix</dt>
            <dd>
              {mustRemove(row) ? "Remove this package" : row.fix ? `Update to ${row.fix} or later` : "No fixed version published yet"}
              {row.fix && row.unfixed > 0 && <span className="muted">. {plural(row.unfixed, "advisory has", "advisories have")} no fix yet</span>}
              {row.fix && !row.direct && !row.malware && <span className="muted">. You don't depend on it directly, so update the package that brings it in or override the version</span>}
            </dd>
            <dt>Imported</dt>
            <dd>
              {row.importCount > 0 ? (
                <>
                  In {plural(row.importCount, "file")}
                  <span className="imports">
                    {row.imports.map((i) => (
                      <button key={i.path} className="link-btn" title="Show in Finder" onClick={() => api.reveal(folder.id, i.path)}>
                        {i.path}:{i.line}
                        {i.test ? " (test)" : ""}
                      </button>
                    ))}
                  </span>
                  {row.importCount > row.imports.length && <span className="muted">and {row.importCount - row.imports.length} more</span>}
                </>
              ) : row.traceable ? (
                <span className="muted">No import found in this folder's source files. It may still run as a tool or through another package</span>
              ) : (
                <span className="muted">{row.ecosystem === "GitHub Actions" ? "Runs in your workflows" : `Imports can't be traced for ${row.ecosystem} packages`}</span>
              )}
            </dd>
          </dl>
          {row.fix && !mustRemove(row) && open.length > 0 && <FixPanel key={row.key} board={board} target={row.key} />}
          {open.length > 0 && (
            <section className="stack tight">
              <h2 className="section-label">{plural(open.length, "advisory", "advisories")}</h2>
              <ul className="advisory-list">
                {open.map((a) => (
                  <FindingItem key={a.id} a={a} row={row} />
                ))}
              </ul>
            </section>
          )}
          {dismissed.length > 0 && (
            <section className="stack tight">
              <h2 className="section-label">Dismissed</h2>
              <ul className="advisory-list">
                {dismissed.map((a) => (
                  <FindingItem key={a.id} a={a} row={row} />
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className="sheet-foot">
          {open.length > 1 && <Dismiss label="Dismiss all" row={row} ids={open.map((a) => a.id)} />}
          <span className="spacer" />
          <button className="btn ghost" onClick={() => setRemoving(true)} title="Stop monitoring this project">
            Stop monitoring {folder.name}
          </button>
        </div>
      </div>
      {removing && (
        <Confirm
          title={`Stop monitoring ${folder.name}?`}
          body="Its findings, its radar and the advisories you dismissed for it are removed from the board. The folder itself is not touched."
          action="Stop monitoring"
          onConfirm={() => api.removeFolder(folder.id)}
          onClose={() => setRemoving(false)}
        />
      )}
    </Dialog>
  );
}

/** Dismissing asks for a reason, so the list stays explainable later. It can be restored at any time. */
function Dismiss({ label, name, row, ids }: { label: string; name?: string; row: PackageRow; ids: string[] }) {
  return (
    <select aria-label={name ? `${label} ${name}` : label} value="" onChange={(e) => api.setDismissed(row.key, ids, e.target.value)}>
      <option value="" disabled>
        {label}…
      </option>
      {REASONS.map((r) => (
        <option key={r}>{r}</option>
      ))}
    </select>
  );
}

function FindingItem({ a, row }: { a: Finding; row: PackageRow }) {
  const facts = [
    a.informational ? "Notice" : `${SEVERITY[a.severity]}${a.score ? ` ${a.score.toFixed(1)}` : ""}`,
    a.epss != null && `${a.epss < 0.01 ? "under 1" : Math.round(a.epss * 100)}% chance of exploitation within 30 days`,
    a.fix && `fixed in ${a.fix}`,
    a.published && `published ${ago(a.published)}`,
  ].filter(Boolean);
  return (
    <li>
      <span>
        <ExternalLink href={`https://osv.dev/vulnerability/${a.id}`} className="mono">
          {a.cve ?? a.id}
        </ExternalLink>{" "}
        {a.summary}
      </span>
      {a.kev && (
        <span className="kev">
          Exploited in attacks, listed by CISA on {a.kev.added}
          {a.kev.ransomware && ". Used in ransomware campaigns"}
        </span>
      )}
      <span className="muted" style={{ fontSize: 12 }}>
        {facts.join(" · ")}
      </span>
      {a.dismissed ? (
        <span className="muted" style={{ fontSize: 12 }}>
          {a.dismissed}.{" "}
          <button className="link-btn" onClick={() => api.setDismissed(row.key, [a.id], null)}>
            Restore
          </button>
        </span>
      ) : (
        <Dismiss label="Dismiss" name={a.cve ?? a.id} row={row} ids={[a.id]} />
      )}
    </li>
  );
}
