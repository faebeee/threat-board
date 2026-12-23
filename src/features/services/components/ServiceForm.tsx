import { useId, useState, type FormEvent } from "react";
import { api, useSnapshot } from "@/shared/api";
import { errorText } from "@/shared/lib/format";
import { Icon } from "@/shared/ui";

export interface ServiceFormProps {
  /** The project that relies on it, or null for a service without a project. */
  folderId: string | null;
}

/** Adds a service by the address of its status page, or a common one with one click. */
export function ServiceForm({ folderId }: ServiceFormProps) {
  const { suggestions } = useSnapshot().services;
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const helpId = useId();

  const add = async (service: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.addService(service, folderId);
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
    </>
  );
}
