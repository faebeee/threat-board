// Findings that are not about a known CVE: other risks, container images, and what changed.
import { useState } from "react";
import { api, type Change, type ImageRow, type Risk, type RiskKind, type Snapshot } from "./api";
import { FixPanel } from "./Fix";
import { Dialog, ExternalLink, Icon, SEVERITY, SEV_SHORT, ago, plural } from "./ui";
import "./threats.css";

const KINDS: { id: RiskKind; label: string }[] = [
  { id: "secret", label: "Secrets" },
  { id: "action", label: "Workflows" },
  { id: "release", label: "New releases" },
  { id: "eol", label: "End of life" },
  { id: "script", label: "Install scripts" },
];
const REASONS: Record<RiskKind, string[]> = {
  secret: ["Not a real secret", "Already revoked", "Meant to be public", "Accepted risk"],
  action: ["We trust the publisher", "Accepted risk"],
  release: ["Reviewed", "Accepted risk"],
  eol: ["Support bought separately", "Upgrade is planned", "Accepted risk"],
  script: ["Reviewed", "Accepted risk"],
};

const isOpen = (r: Risk) => !r.dismissed;
/** Install scripts are an inventory to review, not problems. */
export const openRisks = (risks: Risk[]) => risks.filter((r) => isOpen(r) && r.severity !== "note");

function RiskLevel({ severity }: { severity: Risk["severity"] }) {
  return (
    <span className="sev" data-level={severity === "note" ? "unknown" : severity}>
      {severity === "note" ? "NOTE" : SEV_SHORT[severity]}
    </span>
  );
}

const where = (r: { places: { path: string; line: number }[] }) =>
  r.places[0] && `${r.places[0].path}${r.places[0].line ? `:${r.places[0].line}` : ""}${r.places.length > 1 ? ` +${r.places.length - 1}` : ""}`;

const rowProps = (onOpen: () => void) => ({
  tabIndex: 0,
  onClick: onOpen,
  onKeyDown: (e: React.KeyboardEvent) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onOpen()),
});

export function Risks(props: { board: Snapshot; risks: Risk[]; query: string; showFolder: boolean; fresh: Set<string>; onOpen: (key: string) => void }) {
  const { board, risks } = props;
  const [kind, setKind] = useState<RiskKind | "all" | "dismissed">("all");
  const open = risks.filter(isOpen);
  const dismissed = risks.length - open.length;
  const q = props.query.trim().toLowerCase();
  const rows = risks.filter(
    (r) =>
      (kind === "dismissed" ? r.dismissed : isOpen(r) && (kind === "all" ? r.severity !== "note" : r.kind === kind)) &&
      (!q || `${r.title} ${r.places.map((p) => p.path).join(" ")}`.toLowerCase().includes(q)),
  );
  return (
    <>
      <div className="panel-head" style={{ paddingTop: 8, paddingBottom: 8 }}>
        <div className="segmented small" role="tablist" aria-label="Kind of risk">
          <button role="tab" aria-selected={kind === "all"} onClick={() => setKind("all")}>
            To review {openRisks(risks).length}
          </button>
          {KINDS.map((k) => (
            <button key={k.id} role="tab" aria-selected={kind === k.id} onClick={() => setKind(k.id)}>
              {k.label} {open.filter((r) => r.kind === k.id).length}
            </button>
          ))}
          {dismissed > 0 && (
            <button role="tab" aria-selected={kind === "dismissed"} onClick={() => setKind("dismissed")}>
              Dismissed {dismissed}
            </button>
          )}
        </div>
      </div>
      <div className="panel-body tbl-wrap">
        {rows.length === 0 ? (
          <div className="empty-state">
            {q ? (
              <span>Nothing matches your search.</span>
            ) : (
              <>
                <Icon name="check" size={28} color="var(--accent)" />
                <strong style={{ color: "var(--text)" }}>Nothing found</strong>
                {kind === "release" && !board.settings.releaseDates && <span>Release dates are turned off in Settings.</span>}
              </>
            )}
          </div>
        ) : (
          <table className="t">
            <thead>
              <tr>
                <th scope="col">Risk</th>
                <th scope="col">Severity</th>
                <th scope="col">Where</th>
                {props.showFolder && <th scope="col">Project</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} data-tier={r.severity === "critical" && isOpen(r) ? "act" : undefined} {...rowProps(() => props.onOpen(r.key))}>
                  <th scope="row">
                    {r.title} {props.fresh.has(r.key) && <NewBadge />}
                    <span className="sub clip" style={{ fontFamily: "var(--sans)", maxWidth: 460 }}>
                      {r.dismissed ?? r.detail}
                    </span>
                  </th>
                  <td>
                    <RiskLevel severity={r.severity} />
                  </td>
                  <td className="mono" style={{ fontSize: 12, overflowWrap: "anywhere" }}>
                    {where(r)}
                  </td>
                  {props.showFolder && <td className="muted">{board.folders.find((f) => f.id === r.folderId)?.name}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

export const NewBadge = () => <span className="badge is-new">New</span>;

function Places({ folderId, places }: { folderId: string; places: { path: string; line: number }[] }) {
  return (
    <span className="imports">
      {places.slice(0, 20).map((p) => (
        <button key={`${p.path}:${p.line}`} className="link-btn" title="Show in the file manager" onClick={() => api.reveal(folderId, p.path)}>
          {p.path}
          {p.line > 0 && `:${p.line}`}
        </button>
      ))}
      {places.length > 20 && <span className="muted">and {places.length - 20} more</span>}
    </span>
  );
}

function CloseButton() {
  return (
    <form method="dialog">
      <button className="icon-btn plain" aria-label="Close">
        <Icon name="close" />
      </button>
    </form>
  );
}

export function RiskSheet({ risk, board, onClose }: { risk: Risk; board: Snapshot; onClose: () => void }) {
  const dismiss = (reason: string | null) => api.setDismissed(`${risk.folderId}|risk`, [risk.id], reason);
  return (
    <Dialog className="sheet-right" label={risk.title} onClose={onClose}>
      <div className="sheet">
        <div className="sheet-head">
          <span className="sev" data-level={risk.severity === "note" ? "unknown" : risk.severity}>
            {risk.severity === "note" ? "Note" : SEVERITY[risk.severity]}
          </span>
          <span className="muted" style={{ fontSize: 12 }}>
            {KINDS.find((k) => k.id === risk.kind)?.label} · {board.folders.find((f) => f.id === risk.folderId)?.name}
          </span>
          <span className="spacer" />
          <CloseButton />
        </div>
        <div className="sheet-body">
          <div className="stack tight">
            <h1>{risk.title}</h1>
            <p style={{ color: "var(--text-2)", overflowWrap: "anywhere" }}>{risk.detail}</p>
          </div>
          <section className="stack tight">
            <h2 className="section-label">What to do</h2>
            <p>{risk.advice}</p>
          </section>
          <section className="stack tight">
            <h2 className="section-label">Found in</h2>
            <Places folderId={risk.folderId} places={risk.places} />
          </section>
          {risk.fixable && isOpen(risk) && <FixPanel key={risk.key} board={board} target={risk.key} />}
        </div>
        <div className="sheet-foot">
          {risk.dismissed ? (
            <>
              <span className="muted">Dismissed: {risk.dismissed}</span>
              <button className="btn" onClick={() => dismiss(null)}>
                Restore
              </button>
            </>
          ) : (
            <select aria-label="Dismiss" value="" onChange={(e) => dismiss(e.target.value)}>
              <option value="" disabled>
                Dismiss…
              </option>
              {REASONS[risk.kind].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          )}
          <span className="spacer" />
          {risk.url && (
            <ExternalLink href={risk.url} className="btn">
              More about this <Icon name="external" size={14} />
            </ExternalLink>
          )}
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- containers

export function Containers(props: { board: Snapshot; images: ImageRow[]; query: string; showFolder: boolean; onOpen: (key: string) => void }) {
  const { board } = props;
  const q = props.query.trim().toLowerCase();
  const rows = props.images.filter((i) => !q || i.image.includes(q));
  return (
    <>
      {!board.hasTrivy && props.images.length > 0 && (
        <div className="panel-head">
          <span className="hint">
            To check the system packages inside these images, install the free scanner <ExternalLink href="https://trivy.dev">Trivy</ExternalLink>, for example with{" "}
            <span className="mono">brew install trivy</span>, then press Check now. It runs on this computer.
          </span>
        </div>
      )}
      <div className="panel-body tbl-wrap">
        {rows.length === 0 ? (
          <div className="empty-state">
            <span>{q ? "Nothing matches your search." : "No container images found in Dockerfiles, compose files or workflows."}</span>
          </div>
        ) : (
          <table className="t">
            <thead>
              <tr>
                <th scope="col">Image</th>
                <th scope="col">Used in</th>
                <th scope="col">Vulnerabilities</th>
                {props.showFolder && <th scope="col">Project</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.key} {...rowProps(() => props.onOpen(i.key))}>
                  <th scope="row">
                    <span className="mono" style={{ overflowWrap: "anywhere" }}>
                      {i.image}
                    </span>
                    {(i.floating || i.notes.length > 0) && (
                      <span className="sub" style={{ fontFamily: "var(--sans)", color: "var(--med-text)" }}>
                        {[...i.notes, i.floating && "No fixed version, so it can change without notice"].filter(Boolean).join(". ")}
                      </span>
                    )}
                  </th>
                  <td className="mono" style={{ fontSize: 12, overflowWrap: "anywhere" }}>
                    {where(i)}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <ImageResult row={i} canScan={board.hasTrivy} />
                  </td>
                  {props.showFolder && <td className="muted">{board.folders.find((f) => f.id === i.folderId)?.name}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function ImageResult({ row, canScan }: { row: ImageRow; canScan: boolean }) {
  const s = row.scan;
  const scan = (label: string) => (
    <button className="btn small" onClick={() => api.scanImage(row.image)}>
      {label}
    </button>
  );
  if (s?.running) return <span className="muted">Scanning. The first scan downloads the image…</span>;
  if (!s?.at) return canScan ? scan("Scan image") : <span className="muted">Not scanned</span>;
  return (
    <span className="image-result">
      {s.error ? (
        <span className="error-text">{s.error}</span>
      ) : s.critical + s.high + s.other === 0 ? (
        <span>None known</span>
      ) : (
        <>
          {s.critical > 0 && (
            <span className="sev" data-level="critical">
              {s.critical} CRIT
            </span>
          )}
          {s.high > 0 && (
            <span className="sev" data-level="high">
              {s.high} HIGH
            </span>
          )}
          <span className="muted">{s.other > 0 && `${s.other} other`}</span>
        </>
      )}
      {canScan && scan("Scan again")}
    </span>
  );
}

export function ImageSheet({ row, board, onClose }: { row: ImageRow; board: Snapshot; onClose: () => void }) {
  const s = row.scan;
  const total = s ? s.critical + s.high + s.other : 0;
  return (
    <Dialog className="sheet-right" label={row.image} onClose={onClose}>
      <div className="sheet">
        <div className="sheet-head">
          <span className="muted" style={{ fontSize: 12 }}>
            Container image · {board.folders.find((f) => f.id === row.folderId)?.name}
          </span>
          <span className="spacer" />
          <CloseButton />
        </div>
        <div className="sheet-body">
          <h1 style={{ fontFamily: "var(--mono)", fontSize: 20, overflowWrap: "anywhere" }}>{row.image}</h1>
          <section className="stack tight">
            <h2 className="section-label">Used in</h2>
            <Places folderId={row.folderId} places={row.places} />
          </section>
          {(row.notes.length > 0 || row.floating) && (
            <section className="stack tight">
              <h2 className="section-label">Notes</h2>
              {row.notes.map((n) => (
                <p key={n}>{n}.</p>
              ))}
              {row.floating && <p>The image has no fixed version. Use a version tag, so that a rebuild gives you the same image.</p>}
            </section>
          )}
          <section className="stack tight">
            <h2 className="section-label">System packages</h2>
            <ImageResult row={row} canScan={board.hasTrivy} />
            {s && s.at > 0 && !s.error && (
              <p className="hint">
                Scanned {ago(s.at)} with Trivy on this computer.{" "}
                {total > 0 && (s.fixable > 0 ? `${s.fixable} of ${total} are fixed in newer packages, so a newer base image or a rebuild helps.` : "None of them has a fix yet.")}
              </p>
            )}
            {s && s.top.length > 0 && (
              <ul className="advisory-list">
                {s.top.map((v) => (
                  <li key={`${v.id}${v.package}`}>
                    <span>
                      <span className="sev" data-level={v.severity}>
                        {SEV_SHORT[v.severity]}
                      </span>{" "}
                      <span className="mono">{v.package}</span> {v.title}
                    </span>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {v.id} · {v.installed} · {v.fixed ? `fixed in ${v.fixed}` : "no fix yet"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {s && total > s.top.length && s.top.length > 0 && <p className="hint">Showing the {s.top.length} most severe.</p>}
          </section>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- what changed

export function changesFor(board: Snapshot, folderId: string | null) {
  const own = (l: Change[]) => l.filter((c) => !folderId || c.folderId === folderId);
  const c = board.changes;
  return { since: c.since, new: own(c.new), worse: own(c.worse), resolved: own(c.resolved) };
}

export function ChangesBar({ board, folderId, onOpen }: { board: Snapshot; folderId: string | null; onOpen: () => void }) {
  const c = changesFor(board, folderId);
  if (!c.since) return null;
  const parts = [c.new.length && `${c.new.length} new`, c.worse.length && `${c.worse.length} more urgent`, c.resolved.length && `${c.resolved.length} resolved`].filter(Boolean);
  return (
    <section className="changes-bar" aria-label="What changed">
      <span>
        <strong>{parts.length ? parts.join(", ") : "Nothing changed"}</strong> <span className="muted">since you last marked the board as seen, {ago(c.since)}</span>
      </span>
      {parts.length > 0 && (
        <>
          <button className="btn small" onClick={onOpen}>
            Show changes
          </button>
          <button className="btn small ghost" onClick={() => api.markSeen()} title="Start comparing from now, for all projects">
            Mark as seen
          </button>
        </>
      )}
    </section>
  );
}

export function ChangesSheet(props: { board: Snapshot; folderId: string | null; onOpen: (c: Change) => void; onClose: () => void }) {
  const c = changesFor(props.board, props.folderId);
  const lists: [string, Change[], boolean][] = [
    ["New", c.new, true],
    ["More urgent than before", c.worse, true],
    ["Resolved", c.resolved, false],
  ];
  const count = c.new.length + c.worse.length + c.resolved.length;
  return (
    <Dialog className="sheet-right" label="What changed" onClose={props.onClose}>
      <div className="sheet">
        <div className="sheet-head">
          <span className="muted" style={{ fontSize: 12 }}>
            {plural(count, "change")} since {new Date(c.since * 1000).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}
          </span>
          <span className="spacer" />
          <CloseButton />
        </div>
        <div className="sheet-body">
          <h1>What changed</h1>
          {lists.map(
            ([title, list, linked]) =>
              list.length > 0 && (
                <section key={title} className="stack tight">
                  <h2 className="section-label">
                    {title} · {list.length}
                  </h2>
                  <ul className="advisory-list">
                    {list.map((x) => (
                      <li key={x.key}>
                        {linked ? (
                          <button className="link-btn" onClick={() => props.onOpen(x)}>
                            {x.title}
                          </button>
                        ) : (
                          <span>
                            <Icon name="check" size={14} color="var(--accent)" /> {x.title}
                          </span>
                        )}
                        <span className="muted clip" style={{ fontSize: 12 }}>
                          {props.board.folders.find((f) => f.id === x.folderId)?.name}. {x.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ),
          )}
          {count === 0 && <p className="muted">Nothing changed.</p>}
        </div>
        <div className="sheet-foot">
          <span className="spacer" />
          <form method="dialog">
            <button className="btn primary" onClick={() => api.markSeen()}>
              Mark all as seen
            </button>
          </form>
        </div>
      </div>
    </Dialog>
  );
}
