import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, type CatalogEntry, type Folder, type HealthState, type Ring, type Service, type Snapshot } from "./api";
import { Radar3D } from "./Radar3D";
import { CATEGORIES, CATEGORY, ORDER, RADIUS, RINGS, RING_LABEL, STATE_LABEL, drawState, place, stateOf } from "./radarModel";
import { Confirm, Dialog, ExternalLink, Icon, ago, monogram, plural, short } from "./ui";

export function Radar(props: { board: Snapshot; folder: Folder; scoped: boolean; onIntel: (q: string) => void }) {
  const { board, folder } = props;
  const all = board.services.filter((s) => s.folderId === folder.id);
  const visible = all.filter((s) => !s.hidden);
  const hidden = all.length - visible.length;
  const sorted = [...visible].sort((a, b) => ORDER[stateOf(a)] - ORDER[stateOf(b)] || a.name.localeCompare(b.name));
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Service | "new" | null>(null);
  const [checking, setChecking] = useState(false);
  const [mode, setMode] = useState<"2d" | "3d">(() => (localStorage.getItem("radar-view") === "3d" ? "3d" : "2d"));
  const pickMode = (m: "2d" | "3d") => {
    setMode(m);
    localStorage.setItem("radar-view", m);
  };
  const placed = useMemo(() => place(visible), [visible]);
  const current = sorted.find((s) => s.key === selected) ?? sorted[0];
  const down = visible.filter((s) => s.health?.state === "incident").length;
  const degraded = visible.filter((s) => s.health?.state === "degraded").length;

  async function check() {
    setChecking(true);
    await api.checkServices().finally(() => setChecking(false));
  }

  return (
    <div className="radar-view">
      <section className="radar-panel" aria-labelledby="radar-h">
        <div className="panel-head" style={{ border: 0, padding: "4px 8px 8px" }}>
          <h2 id="radar-h">Service radar</h2>
          <span className="muted" style={{ fontSize: 12 }}>
            {folder.name}
            {!props.scoped && board.folders.length > 1 ? " · choose another project in the menu above" : ""}
          </span>
          <span className="spacer" />
          <div className="segmented small" role="group" aria-label="Radar view">
            <button aria-pressed={mode === "2d"} onClick={() => pickMode("2d")}>
              2D
            </button>
            <button aria-pressed={mode === "3d"} onClick={() => pickMode("3d")}>
              3D
            </button>
          </div>
          <button className="btn small" onClick={check} disabled={checking}>
            <Icon name="refresh" size={12} /> {checking ? "Reading…" : `Status read ${short(board.lastHealth) || "never"}`}
          </button>
        </div>
        {mode === "3d" ? (
          <Radar3D placed={placed} folder={folder} current={current?.key} onSelect={setSelected} />
        ) : (
        <div className="radar" role="group" aria-label={`Services used by ${folder.name}`}>
          <div className="ring r3" />
          <div className="ring r2" />
          <div className="ring r1" />
          <div className="axis-h" />
          <div className="axis-v" />
          <div className="sweep" />
          {RINGS.map((r) => (
            <span key={r.id} className="ring-label" style={{ left: `${50 + RADIUS[r.id]}%`, transform: "translateX(calc(-100% - 6px))" }} title={r.hint}>
              {RING_LABEL[r.id]}
            </span>
          ))}
          {CATEGORIES.map((c, i) => {
            const rad = ((i * 45 + 22.5 - 90) * Math.PI) / 180;
            return (
              <span key={c.id} className="sector-label" style={{ left: `${50 + 46.5 * Math.cos(rad)}%`, top: `${50 + 46.5 * Math.sin(rad)}%` }}>
                {c.label}
              </span>
            );
          })}
          <div className="core" title={folder.path}>
            {folder.name}
          </div>
          {placed.map(({ s, x, y }) => (
            <button
              key={s.key}
              className="node"
              style={{ left: `${x}%`, top: `${y}%` }}
              data-state={drawState(s)}
              data-origin={s.origin}
              aria-pressed={current?.key === s.key}
              aria-label={`${s.name}, ${STATE_LABEL[stateOf(s)]}`}
              onClick={() => setSelected(s.key)}
            >
              <span className="disc">{monogram(s.name)}</span>
              <span className="name">{s.name}</span>
            </button>
          ))}
          {visible.length === 0 && (
            <div className="empty-state" style={{ position: "absolute", left: "50%", top: "64%", transform: "translateX(-50%)", width: "60%" }}>
              <span>No outside services found in {folder.name} yet.</span>
              <button className="btn small" onClick={() => setEditing("new")}>
                <Icon name="plus" size={12} /> Add service
              </button>
            </div>
          )}
        </div>
        )}
        <div className="legend" aria-label="Legend">
          <span>
            <span className="shape" /> Detected
          </span>
          <span>
            <span className="shape sq" /> Added by you
          </span>
          <span>
            <span className="dot" /> Operational
          </span>
          <span>
            <span className="dot" data-state="degraded" /> Degraded
          </span>
          <span>
            <span className="dot" data-state="incident" /> Incident
          </span>
          <span>
            <span className="dot" data-state="unknown" /> Not monitored
          </span>
        </div>
      </section>

      <div className="radar-side">
        {current && <ServiceCard key={current.key} service={current} board={board} onEdit={() => setEditing(current)} onIntel={props.onIntel} />}
        <section className="panel" aria-labelledby="svc-h">
          <div className="panel-head">
            <h2 id="svc-h">Services</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {visible.length}
              {down ? ` · ${down} incident${down === 1 ? "" : "s"}` : ""}
              {degraded ? ` · ${degraded} degraded` : ""}
            </span>
            <span className="spacer" />
            <button className="btn small primary" onClick={() => setEditing("new")}>
              <Icon name="plus" size={12} /> Add service
            </button>
          </div>
          <div className="svc-list">
            {sorted.map((s) => (
              <button key={s.key} aria-pressed={current?.key === s.key} data-state={stateOf(s)} onClick={() => setSelected(s.key)}>
                <span className="dot" data-state={drawState(s)} />
                <span className="clip">{s.name}</span>
                {s.origin === "custom" && <span className="badge">Added</span>}
                <span className="what clip">{s.health?.state === "incident" || s.health?.state === "degraded" ? s.health.description || STATE_LABEL[stateOf(s)] : s.role || CATEGORY[s.category]}</span>
              </button>
            ))}
            {hidden > 0 && (
              <button onClick={() => api.restoreServices(folder.id)}>
                <span className="muted" style={{ fontSize: 12 }}>
                  {plural(hidden, "removed service")}. Show again
                </span>
              </button>
            )}
          </div>
        </section>
      </div>

      {editing && <ServiceSheet folder={folder} service={editing === "new" ? null : editing} existing={all} onClose={() => setEditing(null)} onSaved={(key) => key && setSelected(key)} />}
    </div>
  );
}

function ServiceCard(props: { service: Service; board: Snapshot; onEdit: () => void; onIntel: (q: string) => void }) {
  const s = props.service;
  const h = s.health;
  const state = stateOf(s);
  const [removing, setRemoving] = useState(false);
  const mentions = props.board.news.filter((n) => Date.now() / 1000 - n.published < 30 * 86400 && new RegExp(`\\b${s.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(`${n.title} ${n.summary}`)).length;
  const page = s.statusPage?.replace(/^https?:\/\//, "");
  return (
    <section className="panel svc-card" data-state={state} aria-label={s.name}>
      <div className="svc-head">
        <span className="disc" data-origin={s.origin} data-state={drawState(s)}>
          {monogram(s.name)}
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 className="clip">{s.name}</h2>
          <span className="hint">
            {CATEGORY[s.category] ?? s.category} · {RINGS.find((r) => r.id === s.ring)?.label} · {s.origin === "custom" ? "added by you" : "detected"}
          </span>
        </div>
        <span className="badge" data-state={state}>
          {STATE_LABEL[state]}
        </span>
      </div>

      {h && (h.state === "incident" || h.state === "degraded") && (
        <div className="incident-box" data-state={h.state}>
          {h.incidents.length ? (
            h.incidents.slice(0, 3).map((i) => (
              <div key={i.url || i.name} className="stack tight" style={{ gap: 2 }}>
                <strong>{i.url ? <ExternalLink href={i.url}>{i.name}</ExternalLink> : i.name}</strong>
                <span className="meta">
                  {i.stage && `${i.stage[0].toUpperCase()}${i.stage.slice(1)}`} · {i.impact || "no"} impact · started {ago(i.started)}
                  {i.components.length > 0 && ` · ${i.components.slice(0, 3).join(", ")}${i.components.length > 3 ? "…" : ""}`}
                </span>
              </div>
            ))
          ) : (
            <strong>{h.description}</strong>
          )}
        </div>
      )}
      {h?.state === "unknown" && (
        <p className="hint">
          {h.error ?? h.description}
          {h.lastKnown && `. Last known: ${STATE_LABEL[h.lastKnown as HealthState] ?? h.lastKnown}, ${ago(h.okAt)}`}
        </p>
      )}
      {!h && <p className="hint">{s.statusPage || s.checkUrl ? "Not read yet." : "This provider has no public status feed. Add a health check URL to monitor it."}</p>}

      <dl className="svc-facts">
        <div>
          <dt>Role</dt>
          <dd>{s.role || <span className="muted">Not set</span>}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            {h?.state === "operational" ? h.description || "Operational" : STATE_LABEL[state]}
            {h && <span className="muted"> · read {ago(h.checked)}</span>}
          </dd>
        </div>
        {page && (
          <div>
            <dt>Status page</dt>
            <dd>
              <ExternalLink href={s.statusPage!}>{page}</ExternalLink>
            </dd>
          </div>
        )}
        {s.checkUrl && (
          <div>
            <dt>Health check</dt>
            <dd className="mono" style={{ fontSize: 12 }}>
              {s.checkUrl}
            </dd>
          </div>
        )}
        {s.evidence.length > 0 && (
          <div style={{ gridColumn: "1 / -1" }}>
            <dt>Found in</dt>
            <dd className="mono" style={{ fontSize: 12 }}>
              {s.evidence.join(" · ")}
            </dd>
          </div>
        )}
      </dl>
      <div className="inline-form" style={{ flexWrap: "wrap" }}>
        <button className="btn small" onClick={props.onEdit}>
          Edit
        </button>
        {s.countMentions && (
          <button className="btn small" onClick={() => props.onIntel(s.name)}>
            {mentions ? `${plural(mentions, "report")} in 30 days` : "Search intel"}
          </button>
        )}
        <span className="spacer" />
        <button className="btn small danger" onClick={() => (s.origin === "custom" ? setRemoving(true) : api.removeService(s.folderId, s.id))}>
          Remove
        </button>
      </div>
      {removing && (
        <Confirm
          title={`Remove ${s.name}?`}
          body="It leaves this radar and is no longer monitored. You can add it again later."
          action="Remove"
          onConfirm={() => api.removeService(s.folderId, s.id)}
          onClose={() => setRemoving(false)}
        />
      )}
    </section>
  );
}

function ServiceSheet(props: { folder: Folder; service: Service | null; existing: Service[]; onClose: () => void; onSaved: (key: string | null) => void }) {
  const edit = props.service;
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<CatalogEntry | "custom" | null>(edit ? (edit.origin === "custom" ? "custom" : null) : null);
  const [name, setName] = useState(edit?.name ?? "");
  const [category, setCategory] = useState(edit?.category ?? "hosting");
  const [ring, setRing] = useState<Ring>(edit?.ring ?? "runs");
  const [role, setRole] = useState(edit?.role ?? "");
  const [statusPage, setStatusPage] = useState(edit?.origin === "custom" ? (edit.statusPage ?? "") : "");
  const [checkUrl, setCheckUrl] = useState(edit?.checkUrl ?? "");
  const [mentions, setMentions] = useState(edit?.countMentions ?? true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void api.catalog().then(setCatalog);
  }, []);

  const onRadar = new Set(props.existing.filter((s) => !s.hidden).map((s) => s.id));
  const q = query.trim().toLowerCase();
  const results = catalog.filter((c) => !q || c.name.toLowerCase().includes(q) || (CATEGORY[c.category] ?? "").toLowerCase().includes(q));
  const choosing = !edit && picked === null;
  const fromCatalog = picked && picked !== "custom" ? picked : null;
  const detected = edit?.origin === "detected";

  function pick(c: CatalogEntry | "custom") {
    setPicked(c);
    if (c === "custom") {
      setName(query.trim());
    } else {
      setName(c.name);
      setCategory(c.category);
      setRing(c.ring);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api.saveService(props.folder.id, {
        id: edit?.id ?? null,
        catalogId: fromCatalog?.id ?? null,
        name,
        category,
        ring,
        role,
        statusPage: picked === "custom" ? statusPage || null : null,
        checkUrl: checkUrl || null,
        countMentions: mentions,
      });
      props.onSaved(edit?.key ?? null);
      props.onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  }

  const title = edit ? `Edit ${edit.name}` : "Add a service";
  return (
    <Dialog className="sheet-right" label={title} onClose={props.onClose}>
      <form className="sheet" onSubmit={save}>
        <div className="sheet-head">
          <strong style={{ fontFamily: "var(--display)", fontSize: 17 }}>{title}</strong>
          <span className="muted" style={{ fontSize: 12 }}>
            to {props.folder.name}
          </span>
          <span className="spacer" />
          <button type="button" className="icon-btn plain" aria-label="Close" onClick={props.onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="sheet-body">
          {choosing ? (
            <div className="stack tight">
              <input type="search" autoFocus placeholder="Search providers: Vercel, GitHub, Stripe…" aria-label="Search providers" value={query} onChange={(e) => setQuery(e.target.value)} />
              <div className="results" role="listbox" aria-label="Providers">
                {results.map((c) => (
                  <button type="button" role="option" aria-selected={false} key={c.id} disabled={onRadar.has(c.id)} onClick={() => pick(c)}>
                    <span className="mono-disc">{monogram(c.name)}</span>
                    <span className="grow" style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
                      <span>{c.name}</span>
                      <span className="hint">
                        {CATEGORY[c.category]} · {c.statusPage ? "status page monitored" : "no public status feed"}
                      </span>
                    </span>
                    {onRadar.has(c.id) && <span className="hint">On the radar</span>}
                  </button>
                ))}
                <button type="button" role="option" aria-selected={false} onClick={() => pick("custom")}>
                  <span className="mono-disc add-disc">
                    <Icon name="plus" size={14} />
                  </span>
                  <span>{q ? `Add “${query.trim()}” as your own service` : "Add your own service"}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {!edit && (
                <button type="button" className="link-btn" onClick={() => setPicked(null)}>
                  ← Choose another provider
                </button>
              )}
              {picked === "custom" ? (
                <div className="two-col" style={{ gap: 16 }}>
                  <label className="field">
                    <span>Name</span>
                    <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
                  </label>
                  <label className="field">
                    <span>Kind</span>
                    <select value={category} onChange={(e) => setCategory(e.target.value)}>
                      {CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : (
                <div className="svc-head">
                  <span className="disc">{monogram(name)}</span>
                  <div>
                    <h2>{name}</h2>
                    <span className="hint">
                      {CATEGORY[category]}
                      {detected ? ` · found in ${edit!.evidence.slice(0, 2).join(", ")}` : ""}
                    </span>
                  </div>
                </div>
              )}
              <label className="field">
                <span>What it does for this project</span>
                <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Production hosting, transactional email" />
              </label>
              <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="label" style={{ fontSize: 12, fontWeight: 600, color: "var(--text-2)", marginBottom: 6 }}>
                  Ring
                </legend>
                <div className="ring-pick">
                  {RINGS.map((r) => (
                    <label key={r.id}>
                      <span className="t">
                        <input type="radio" name="ring" value={r.id} checked={ring === r.id} onChange={() => setRing(r.id)} />
                        {r.label}
                      </span>
                      <span className="hint">{r.hint}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="stack tight">
                <span className="section-label">Monitoring</span>
                {picked === "custom" ? (
                  <label className="field">
                    <span>Status page</span>
                    <input inputMode="url" spellCheck={false} autoCapitalize="off" value={statusPage} onChange={(e) => setStatusPage(e.target.value)} placeholder="https://status.example.com" />
                    <span className="hint">Most providers use Atlassian Statuspage. Its incidents show on the radar.</span>
                  </label>
                ) : (
                  <p className="hint">
                    {(fromCatalog?.statusPage ?? edit?.statusPage) ? (
                      <>
                        Status page <span className="mono">{(fromCatalog?.statusPage ?? edit?.statusPage)!.replace(/^https:\/\//, "")}</span> is read every 5 minutes.
                      </>
                    ) : (
                      "This provider has no public status feed. Add a health check URL below to monitor it."
                    )}
                  </p>
                )}
                <label className="field">
                  <span>Health check URL (optional)</span>
                  <input inputMode="url" spellCheck={false} autoCapitalize="off" value={checkUrl} onChange={(e) => setCheckUrl(e.target.value)} placeholder="https://api.example.com/health" />
                  <span className="hint">Requested every 5 minutes with a 10 second timeout. A 2xx answer counts as operational.</span>
                </label>
                <label className="check-row">
                  <input type="checkbox" checked={mentions} onChange={(e) => setMentions(e.target.checked)} />
                  Rank news that mentions {name || "this service"} as relevant to this project
                </label>
              </div>
              {error && (
                <p className="error-text" role="alert">
                  {error}
                </p>
              )}
            </>
          )}
        </div>
        <div className="sheet-foot">
          <span className="spacer" />
          <button type="button" className="btn" onClick={props.onClose}>
            Cancel
          </button>
          {!choosing && (
            <button className="btn primary" disabled={saving}>
              {saving ? "Saving…" : edit ? "Save" : "Add to radar"}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
