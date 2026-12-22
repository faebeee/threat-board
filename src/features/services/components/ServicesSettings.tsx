import { useId, useState, type FormEvent } from "react";
import { api, useSnapshot, type Service } from "@/shared/api";
import { ago, errorText } from "@/shared/lib/format";
import { Confirm, ExternalLink, Icon, StatusDot, useAction } from "@/shared/ui";
import { describeService } from "../model/services";

/** The services whose status page is watched: add one by name or address, see how each is doing, remove it. */
export function ServicesSettings() {
  const { watched, suggestions } = useSnapshot().services;
  const run = useAction();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Service | null>(null);
  const inputId = useId();
  const helpId = useId();

  const add = async (service: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.addService(service);
      setInput("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void add(input);
  };

  return (
    <>
      <div className="stack tight">
        <h2>Services</h2>
        <p className="hint">
          The status pages of services you rely on, read every 5 minutes. Problems show on the overview and in the status bar. They don’t change the threat
          level: an outage is not a security finding.
        </p>
      </div>

      <form className="stack tight" onSubmit={submit}>
        <div className="field">
          <label htmlFor={inputId} className="label">
            Add a service
          </label>
          <span className="inline-form">
            <input
              id={inputId}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="www.githubstatus.com"
              aria-describedby={helpId}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              required
            />
            <button className="btn primary tall" disabled={busy}>
              {busy ? "Adding…" : "Add service"}
            </button>
          </span>
        </div>
        {error && (
          <p className="error-text" role="alert">
            {error}.
          </p>
        )}
        <p id={helpId} className="hint">
          The address of a status page built with Atlassian Statuspage, incident.io or UptimeRobot. For a page on stats.uptimerobot.com, enter its full link.
        </p>
      </form>

      {watched.length > 0 ? (
        <ul className="list-box" aria-label="Watched services">
          {watched.map((s) => {
            const { state, text } = describeService(s);
            return (
              <li key={s.id}>
                <span className="grow">
                  <span className="clip">{s.name}</span>
                  <span className="mono hint clip">
                    <ExternalLink href={s.url}>{s.url.replace("https://", "")}</ExternalLink>
                  </span>
                </span>
                <span className="status-text source-status" title={`${text}. Checked ${ago(s.checked)}`}>
                  <StatusDot state={state} />
                  <span className={state === "error" ? "error-text clip" : "hint clip"}>{text}</span>
                </span>
                <button className="icon-btn plain" aria-label={`Remove ${s.name}`} onClick={() => setRemoving(s)}>
                  <Icon name="x" size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="hint">No service watched yet.</p>
      )}

      {suggestions.length > 0 && (
        <div className="stack tight">
          <h3>Common services</h3>
          <ul className="service-chips" aria-label="Common services">
            {suggestions.map((s) => (
              <li key={s.url}>
                <button className="btn small" disabled={busy} onClick={() => void add(s.name)} aria-label={`Add ${s.name}`} title={s.url}>
                  <Icon name="plus" size={12} />
                  {s.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {removing && (
        <Confirm
          title={`Remove ${removing.name}?`}
          body="Its status page is no longer read. You can add the service again later."
          action="Remove"
          onConfirm={() => run(api.removeService(removing.id))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
