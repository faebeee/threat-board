import { useId, useState, type FormEvent } from "react";
import { api, useSnapshot, type Source } from "@/shared/api";
import { Confirm, ExternalLink, Icon, StatusDot, useAction } from "@/shared/ui";
import { describeSource } from "../model/sources";
import { useBusyAction } from "../hooks/useBusyAction";

/** News sources, X searches and the X token. */
export function SourcesSettings() {
  const { sources, hasXToken } = useSnapshot();
  const toggle = useAction();
  const { busy, error, run } = useBusyAction<"source" | "token">();
  const [input, setInput] = useState("");
  const [token, setToken] = useState("");
  const [removing, setRemoving] = useState<Source | null>(null);
  const inputId = useId();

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
        <div className="field">
          <label htmlFor={inputId} className="label">
            Add a source
          </label>
          <span className="inline-form">
            <input
              id={inputId}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="krebsonsecurity.com"
              aria-describedby="source-help"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              required
            />
            <button className="btn primary tall" disabled={busy === "source"}>
              {busy === "source" ? "Adding…" : "Add source"}
            </button>
          </span>
        </div>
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
        {sources.map((s) => (
          <li key={s.id}>
            <input type="checkbox" checked={s.enabled} aria-label={`Read ${s.name}`} onChange={(e) => toggle(api.toggleSource(s.id, e.target.checked))} />
            <span className="grow">
              <span className="clip">
                {s.name} <span className="badge">{s.kind === "x" ? "X" : "Feed"}</span>
              </span>
              <span className="mono hint clip">{s.target}</span>
            </span>
            <span className="status-text source-status">
              <StatusDot state={!s.enabled ? "off" : s.error ? "error" : "ok"} />
              <span className={s.enabled && s.error ? "error-text clip" : "hint clip"} title={s.error ?? undefined}>
                {describeSource(s)}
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
        {hasXToken ? (
          <span className="inline-form centered">
            <span className="status-text grow-1">
              <StatusDot /> A token is saved in your keychain.
            </span>
            <button type="button" className="btn" disabled={busy === "token"} onClick={() => void run("token", () => api.setXToken(""))}>
              Remove token
            </button>
          </span>
        ) : (
          <span className="inline-form">
            <input
              type="password"
              aria-label="X bearer token"
              placeholder="Bearer token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
              required
            />
            <button className="btn tall" disabled={busy === "token"}>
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
          <ExternalLink href="https://console.x.com">X developer console</ExternalLink> and set a spending limit there. Situation Board reads 10 posts per
          source at first, then only new ones, up to 50 per check.
        </p>
      </form>

      {removing && (
        <Confirm
          title={`Remove ${removing.name}?`}
          body="Its items disappear from the intel stream. You can add the source again later."
          action="Remove"
          onConfirm={() => toggle(api.removeSource(removing.id))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
