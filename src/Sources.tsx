import { useState, type FormEvent } from "react";
import { api, type Snapshot, type Source } from "./api";
import { Confirm, ExternalLink, ago } from "./ui";

export function Sources({ board }: { board: Snapshot }) {
  const [input, setInput] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<"source" | "token" | null>(null);
  const [error, setError] = useState<{ at: "source" | "token"; text: string } | null>(null);
  const [removing, setRemoving] = useState<Source | null>(null);
  const { settings } = board;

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

  function addSource(e: FormEvent) {
    e.preventDefault();
    void run("source", async () => {
      await api.addSource(input);
      setInput("");
    });
  }

  function saveToken(e: FormEvent) {
    e.preventDefault();
    void run("token", async () => {
      await api.setXToken(token);
      setToken("");
    });
  }

  return (
    <section className="sources">
      <header>
        <h1>Sources</h1>
        <p>Where the news comes from, and how often everything is checked.</p>
      </header>

      <form onSubmit={addSource}>
        <label htmlFor="source">Add a source</label>
        <div className="field">
          <input
            id="source"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="krebsonsecurity.com"
            aria-describedby="source-help"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            required
          />
          <button className="primary" disabled={busy === "source"}>
            {busy === "source" ? "Adding…" : "Add source"}
          </button>
        </div>
        {error?.at === "source" && (
          <p className="warn" role="alert">
            {error.text}.
          </p>
        )}
        <p id="source-help" className="quiet">
          A website or feed address, a subreddit, a GitHub repository or a Mastodon profile. For X, enter an @account, or a
          search that starts with x: such as <em>x: npm malware</em>.
        </p>
      </form>

      <ul className="source-list">
        {board.sources.map((s) => (
          <li key={s.id}>
            <label>
              <input type="checkbox" checked={s.enabled} onChange={(e) => api.toggleSource(s.id, e.target.checked)} />
              <span>
                {s.name}
                <span className="quiet target">{s.target}</span>
              </span>
            </label>
            {s.enabled && s.error ? (
              <span className="warn">{s.error}</span>
            ) : (
              <span className="quiet">{s.enabled ? `Read ${ago(s.lastFetch)}` : "Paused"}</span>
            )}
            <button type="button" aria-label={`Remove ${s.name}`} onClick={() => setRemoving(s)}>
              Remove
            </button>
          </li>
        ))}
      </ul>

      <form onSubmit={saveToken}>
        <label htmlFor="token">X API token</label>
        {board.hasXToken ? (
          <div className="field">
            <p>A token is saved in your keychain.</p>
            <button type="button" disabled={busy === "token"} onClick={() => run("token", () => api.setXToken(""))}>
              Remove token
            </button>
          </div>
        ) : (
          <div className="field">
            <input id="token" type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" required />
            <button disabled={busy === "token"}>{busy === "token" ? "Saving…" : "Save token"}</button>
          </div>
        )}
        {error?.at === "token" && (
          <p className="warn" role="alert">
            {error.text}
          </p>
        )}
        <p className="quiet">
          X only allows access through its paid API, which bills every post it returns. Create a bearer token in the{" "}
          <ExternalLink href="https://console.x.com">X developer console</ExternalLink> and set a spending limit there. Situation
          Board reads 10 posts per source at first, then only new ones, up to 50 per check.
        </p>
      </form>

      <fieldset>
        <legend>Checks</legend>
        <label>
          Folders, advisories and feeds
          <select
            value={settings.intervalMinutes}
            onChange={(e) => api.setSettings({ ...settings, intervalMinutes: Number(e.target.value) })}
          >
            <option value={15}>Every 15 minutes</option>
            <option value={60}>Every hour</option>
            <option value={360}>Every 6 hours</option>
            <option value={1440}>Once a day</option>
          </select>
        </label>
        <label>
          X
          <select
            value={settings.xIntervalMinutes}
            onChange={(e) => api.setSettings({ ...settings, xIntervalMinutes: Number(e.target.value) })}
          >
            <option value={60}>Every hour</option>
            <option value={180}>Every 3 hours</option>
            <option value={720}>Every 12 hours</option>
            <option value={1440}>Once a day</option>
          </select>
        </label>
        <label>
          Notify me when something new needs action
          <input
            type="checkbox"
            checked={settings.notifications}
            onChange={(e) => api.setSettings({ ...settings, notifications: e.target.checked })}
          />
        </label>
      </fieldset>

      {removing && (
        <Confirm
          title={`Remove ${removing.name}?`}
          body="Its items disappear from News. You can add the source again later."
          action="Remove"
          onConfirm={() => api.removeSource(removing.id)}
          onClose={() => setRemoving(null)}
        />
      )}
    </section>
  );
}
