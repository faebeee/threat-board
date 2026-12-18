import { useState, type FormEvent } from "react";
import { api, type Folder, type Snapshot, type Source } from "./api";
import { SummarySettings } from "./Summary";
import { Confirm, Dialog, ExternalLink, Icon, ago, plural } from "./ui";

export type SettingsTab = "projects" | "sources" | "checks";
const TABS: { id: SettingsTab; label: string }[] = [
  { id: "projects", label: "Projects" },
  { id: "sources", label: "Sources" },
  { id: "checks", label: "Checks & alerts" },
];

export function Settings(props: { board: Snapshot; tab: SettingsTab; onTab: (t: SettingsTab) => void; onClose: () => void; onAdd: () => void }) {
  return (
    <Dialog className="modal" label="Settings" onClose={props.onClose}>
      <div className="modal-box">
        <div className="modal-head">
          <h1>Settings</h1>
          <span className="spacer" />
          <form method="dialog">
            <button className="icon-btn plain" aria-label="Close">
              <Icon name="close" />
            </button>
          </form>
        </div>
        <div className="settings">
          <nav aria-label="Settings sections">
            {TABS.map((t) => (
              <button key={t.id} aria-current={props.tab === t.id ? "page" : undefined} onClick={() => props.onTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="content">
            {props.tab === "projects" && <Projects board={props.board} onAdd={props.onAdd} />}
            {props.tab === "sources" && <Sources board={props.board} />}
            {props.tab === "checks" && <Checks board={props.board} />}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function Projects({ board, onAdd }: { board: Snapshot; onAdd: () => void }) {
  const [removing, setRemoving] = useState<Folder | null>(null);
  return (
    <>
      <div className="stack tight">
        <h2>Projects</h2>
        <p className="hint">Each project is a folder on this computer. It is scanned again whenever a lockfile changes.</p>
      </div>
      <ul className="list-box">
        {board.folders.map((f) => {
          const gaps = f.lockfiles.filter((l) => l.warning).length + f.uncovered.length;
          const services = board.services.filter((s) => s.folderId === f.id && !s.hidden).length;
          return (
            <li key={f.id}>
              <span className="dot" data-state={f.error ? "error" : gaps ? "warn" : "ok"} />
              <span className="grow">
                <strong className="clip">{f.name}</strong>
                <span className="mono hint clip" title={f.path}>
                  {f.path}
                </span>
                <span className="hint">
                  {f.error
                    ? f.error
                    : `${plural(f.lockfiles.length, "lockfile")} · ${plural(f.packageCount, "package")} · ${plural(services, "service")} · scanned ${ago(f.lastScan)}${gaps ? ` · ${plural(gaps, "gap")} in coverage` : ""}`}
                </span>
              </span>
              <button className="btn small" onClick={() => api.reveal(f.id, "")}>
                Show
              </button>
              <button className="btn small danger" onClick={() => setRemoving(f)}>
                Remove
              </button>
            </li>
          );
        })}
      </ul>
      <div>
        <button className="btn" onClick={onAdd}>
          <Icon name="plus" size={14} /> Add project…
        </button>
      </div>
      <p className="hint">Package names and versions are sent to the OSV database, including names of private packages. Your source code never leaves this computer.</p>
      {removing && (
        <Confirm
          title={`Stop monitoring ${removing.name}?`}
          body="Its findings, its radar and the advisories you dismissed for it are removed from the board. The folder itself is not touched."
          action="Stop monitoring"
          onConfirm={() => api.removeFolder(removing.id)}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}

function Sources({ board }: { board: Snapshot }) {
  const [input, setInput] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"source" | "token" | null>(null);
  const [error, setError] = useState<{ at: "source" | "token"; text: string } | null>(null);
  const [removing, setRemoving] = useState<Source | null>(null);

  async function run(at: "source" | "token", job: () => Promise<void>) {
    setBusy(at);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError({ at, text: String(e) });
    } finally {
      setBusy(null);
    }
  }

  const addSource = (e: FormEvent) => {
    e.preventDefault();
    void run("source", async () => {
      await api.addSource(input);
      setInput("");
    });
  };
  const saveToken = (e: FormEvent) => {
    e.preventDefault();
    void run("token", async () => {
      await api.setXToken(token);
      setToken("");
    });
  };

  return (
    <>
      <div className="stack tight">
        <h2>Sources</h2>
        <p className="hint">Advisories from OSV, GitHub and CISA are always read. These add news and posts to the intel stream.</p>
      </div>
      <form className="stack tight" onSubmit={addSource}>
        <label className="field">
          <span>Add a source</span>
          <span className="inline-form">
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="krebsonsecurity.com" aria-describedby="source-help" autoCapitalize="off" autoCorrect="off" spellCheck={false} required />
            <button className="btn primary" disabled={busy === "source"} style={{ height: 40 }}>
              {busy === "source" ? "Adding…" : "Add source"}
            </button>
          </span>
        </label>
        {error?.at === "source" && (
          <p className="error-text" role="alert">
            {error.text}.
          </p>
        )}
        <p id="source-help" className="hint">
          A website or feed address, a subreddit, a GitHub repository or a Mastodon profile. For X, enter an @account, or a search that starts with x: such as{" "}
          <span className="mono">x: npm malware</span>.
        </p>
      </form>

      <ul className="list-box">
        {board.sources.map((s) => (
          <li key={s.id}>
            <input type="checkbox" checked={s.enabled} aria-label={`Read ${s.name}`} onChange={(e) => api.toggleSource(s.id, e.target.checked)} />
            <span className="grow">
              <span className="clip">
                {s.name} <span className="badge">{s.kind === "x" ? "X" : "Feed"}</span>
              </span>
              <span className="mono hint clip">{s.target}</span>
            </span>
            <span className="status-text" style={{ maxWidth: 240 }}>
              <span className="dot" data-state={!s.enabled ? "off" : s.error ? "error" : "ok"} />
              <span className={s.enabled && s.error ? "error-text clip" : "hint clip"} title={s.error ?? undefined}>
                {!s.enabled ? "Paused" : s.error ? s.error : s.lastFetch ? `Read ${ago(s.lastFetch)}` : "Not read yet"}
              </span>
            </span>
            <button className="icon-btn plain" aria-label={`Remove ${s.name}`} onClick={() => setRemoving(s)}>
              <Icon name="x" size={14} />
            </button>
          </li>
        ))}
      </ul>

      <form className="stack tight" onSubmit={saveToken}>
        <h2>X API token</h2>
        {board.hasXToken ? (
          <span className="inline-form" style={{ alignItems: "center" }}>
            <span className="status-text" style={{ flex: 1 }}>
              <span className="dot" /> A token is saved in your keychain.
            </span>
            <button type="button" className="btn" disabled={busy === "token"} onClick={() => run("token", () => api.setXToken(""))}>
              Remove token
            </button>
          </span>
        ) : (
          <span className="inline-form">
            <input type="password" aria-label="X bearer token" placeholder="Bearer token" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" required />
            <button className="btn" disabled={busy === "token"} style={{ height: 40 }}>
              {busy === "token" ? "Saving…" : "Save token"}
            </button>
          </span>
        )}
        {error?.at === "token" && (
          <p className="error-text" role="alert">
            {error.text}
          </p>
        )}
        <p className="hint">
          X only allows access through its paid API, which bills every post it returns. Create a bearer token in the{" "}
          <ExternalLink href="https://console.x.com">X developer console</ExternalLink> and set a spending limit there. Situation Board reads 10 posts per source at first,
          then only new ones, up to 50 per check.
        </p>
      </form>

      {removing && (
        <Confirm
          title={`Remove ${removing.name}?`}
          body="Its items disappear from the intel stream. You can add the source again later."
          action="Remove"
          onConfirm={() => api.removeSource(removing.id)}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}

function Checks({ board }: { board: Snapshot }) {
  const { settings } = board;
  const [checking, setChecking] = useState(false);
  const monitored = board.services.filter((s) => !s.hidden && (s.statusPage || s.checkUrl)).length;
  return (
    <>
      <div className="stack tight">
        <h2>Checks</h2>
        <p className="hint">Lockfile changes are picked up right away. Everything else is checked on a schedule.</p>
      </div>
      <div className="two-col">
        <label className="field">
          <span>Projects, advisories and feeds</span>
          <select value={settings.intervalMinutes} onChange={(e) => api.setSettings({ ...settings, intervalMinutes: Number(e.target.value) })}>
            <option value={15}>Every 15 minutes</option>
            <option value={60}>Every hour</option>
            <option value={360}>Every 6 hours</option>
            <option value={1440}>Once a day</option>
          </select>
        </label>
        <label className="field">
          <span>X searches</span>
          <select value={settings.xIntervalMinutes} onChange={(e) => api.setSettings({ ...settings, xIntervalMinutes: Number(e.target.value) })}>
            <option value={60}>Every hour</option>
            <option value={180}>Every 3 hours</option>
            <option value={720}>Every 12 hours</option>
            <option value={1440}>Once a day</option>
          </select>
        </label>
      </div>
      <label className="check-row" style={{ alignItems: "flex-start" }}>
        <input type="checkbox" checked={settings.releaseDates} onChange={(e) => api.setSettings({ ...settings, releaseDates: e.target.checked })} />
        <span>
          Warn about packages released in the last 7 days
          <span className="hint" style={{ display: "block" }}>
            Looks up each installed version once at npm, PyPI or crates.io. Packages from private registries in your .npmrc are left out.
          </span>
        </span>
      </label>
      <SummarySettings settings={settings} />
      <div className="stack tight">
        <h2>Service health</h2>
        <p className="hint">
          Status pages and health checks of the services on your radars are read every 5 minutes, separately from the checks above. {plural(monitored, "service")}{" "}
          monitored, last read {ago(board.lastHealth)}.
        </p>
        <div>
          <button
            className="btn"
            disabled={checking}
            onClick={async () => {
              setChecking(true);
              await api.checkServices().finally(() => setChecking(false));
            }}
          >
            <Icon name="refresh" size={14} /> {checking ? "Reading status pages…" : "Read status pages now"}
          </button>
        </div>
      </div>
      <div className="stack tight">
        <h2>Alerts</h2>
        <label className="check-row">
          <input type="checkbox" checked={settings.notifications} onChange={(e) => api.setSettings({ ...settings, notifications: e.target.checked })} />
          Notify me when something new needs action, or a service I rely on has a new incident
        </label>
      </div>
    </>
  );
}
