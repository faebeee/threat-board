import { useId, useMemo, useState, type FormEvent } from "react";
import { api, useSnapshot, type CatalogProduct, type TrackedSoftware } from "@/shared/api";
import { Confirm, useAction } from "@/shared/ui";
import { errorText, plural } from "@/shared/lib/format";
import { searchCatalog } from "../model/software";
import { TrackedSoftwareRow } from "./TrackedSoftwareRow";

/** Third-party software and services you use: track them from the catalog or by name, and take up what was found. */
export function SoftwareSettings() {
  const { software, settings } = useSnapshot();
  const run = useAction();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TrackedSoftware | null>(null);
  const searchId = useId();
  const tracked = useMemo(() => new Set(software.products.map((p) => p.id)), [software.products]);
  const matches = searchCatalog(software.catalog, query, tracked);
  const exact = matches.some((m) => [m.name, ...m.names].some((n) => n.toLowerCase() === query.trim().toLowerCase()));

  const track = async (catalog: CatalogProduct | null, version = "") => {
    setBusy(true);
    setError(null);
    try {
      await api.trackSoftware({ catalog: catalog?.id ?? "", name: catalog ? "" : query.trim(), names: [], version, scope: "computer" });
      setQuery("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (query.trim()) void track(matches[0] && (exact || matches.length === 1) ? matches[0] : null);
  };

  return (
    <>
      <div className="stack tight">
        <h2>Your software</h2>
        <p className="hint">
          Apps, tools and services you rely on outside your lockfiles, such as a password manager, Docker or Kubernetes. Security news and exploited
          vulnerabilities that name them reach the intel stream, and their risks appear on the board under Your software.
        </p>
      </div>

      <form className="stack tight" onSubmit={submit}>
        <div className="field">
          <label htmlFor={searchId} className="label">
            Track software
          </label>
          <span className="inline-form">
            <input
              id={searchId}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="1Password, Docker, Kubernetes…"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby="software-help"
            />
            <button className="btn primary tall" disabled={busy || !query.trim()}>
              {busy ? "Adding…" : "Track"}
            </button>
          </span>
        </div>
        {query.trim() && (
          <ul className="list-box" aria-label="Matching software">
            {matches.map((m) => (
              <li key={m.id}>
                <span className="grow">
                  <span className="clip">
                    {m.name} <span className="badge">{m.kind}</span>
                  </span>
                </span>
                <button type="button" className="btn" disabled={busy} onClick={() => void track(m)}>
                  Track {m.name}
                </button>
              </li>
            ))}
            {!exact && (
              <li>
                <span className="grow hint">Not in the catalog? News that names it still reaches the intel stream.</span>
                <button type="button" className="btn" disabled={busy} onClick={() => void track(null)}>
                  Track “{query.trim()}” by name
                </button>
              </li>
            )}
          </ul>
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}.
          </p>
        )}
        <p id="software-help" className="hint">
          Leave the version empty to use the one found on this computer. With a version, known vulnerabilities and the end of support are checked too.
        </p>
      </form>

      {software.products.length > 0 ? (
        <ul className="list-box" aria-label="Tracked software">
          {software.products.map((p) => (
            <TrackedSoftwareRow key={`${p.id}:${p.setVersion}`} product={p} onRemove={setRemoving} />
          ))}
        </ul>
      ) : (
        <p className="hint">Nothing tracked yet.</p>
      )}

      {software.suggestions.length > 0 && (
        <div className="stack tight">
          <h2>Found on this computer and in your projects</h2>
          <ul className="list-box" aria-label="Suggested software">
            {software.suggestions.map((s) => (
              <li key={s.id}>
                <span className="grow">
                  <span className="clip">
                    {s.name} {s.version && <span className="mono hint">{s.version}</span>}
                  </span>
                  <span className="hint clip">
                    {[s.place && `Found as ${s.place}`, s.projects.length > 0 && `Used in ${plural(s.projects.length, "project")}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => void track({ id: s.id, name: s.name, kind: s.kind, names: [] })}
                  aria-label={`Track ${s.name}`}
                >
                  Track
                </button>
                <button className="btn" onClick={() => run(api.ignoreSoftware(s.id))} aria-label={`Don't suggest ${s.name}`}>
                  Don’t suggest
                </button>
              </li>
            ))}
          </ul>
          {!settings.machine && <p className="hint">Turn on the check of this computer under Checks to find the software installed here.</p>}
        </div>
      )}

      <label className="check-row top">
        <input type="checkbox" checked={settings.nvd} onChange={(e) => run(api.setSettings({ ...settings, nvd: e.target.checked }))} />
        <span>
          Look up versions in the National Vulnerability Database
          <span className="hint block">
            Sends the names and versions of tracked software, never anything about your code, to the US NVD once a day. It knows closed-source products that OSV
            does not, such as 1Password or Zoom. Off unless you turn it on.
          </span>
        </span>
      </label>

      {removing && (
        <Confirm
          title={`Stop tracking ${removing.name}?`}
          body="Its risks leave the board, and the vendor feed added with it is removed from your sources. You can track it again later."
          action="Stop tracking"
          onConfirm={() => run(api.untrackSoftware(removing.id))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
