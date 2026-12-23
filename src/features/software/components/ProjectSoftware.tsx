import { useId, useMemo, useState, type FormEvent } from "react";
import { api, useSnapshot, type CatalogProduct, type Folder, type TrackedSoftware } from "@/shared/api";
import { Confirm, useAction } from "@/shared/ui";
import { errorText } from "@/shared/lib/format";
import { searchCatalog, suggestionsFor } from "../model/software";
import { TrackedSoftwareRow } from "./TrackedSoftwareRow";
import { UnconnectedSoftware } from "./UnconnectedSoftware";

/** The software one project uses outside its lockfiles: track it from the catalog or by name, and take up what was found. */
export function ProjectSoftware({ folder }: { folder: Folder }) {
  const { software, settings } = useSnapshot();
  const run = useAction();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TrackedSoftware | null>(null);
  const searchId = useId();
  const products = useMemo(() => software.products.filter((p) => p.folderId === folder.id), [software.products, folder.id]);
  const tracked = useMemo(() => new Set(products.map((p) => p.id)), [products]);
  const suggestions = suggestionsFor(software.suggestions, folder.id);
  const matches = searchCatalog(software.catalog, query, tracked);
  const exact = matches.some((m) => [m.name, ...m.names].some((n) => n.toLowerCase() === query.trim().toLowerCase()));

  const track = async (catalog: CatalogProduct | null, version = "") => {
    setBusy(true);
    setError(null);
    try {
      await api.trackSoftware({ folderId: folder.id, catalog: catalog?.id ?? "", name: catalog ? "" : query.trim(), names: [], version });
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
        <h2>Software</h2>
        <p className="hint">
          Apps, tools and platforms {folder.name} relies on outside its lockfiles, such as Docker, Kubernetes or PostgreSQL. Each project has its own version.
          Security news and exploited vulnerabilities that name them reach the intel stream, and their risks appear with the project’s findings.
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

      {products.length > 0 ? (
        <ul className="list-box" aria-label="Tracked software">
          {products.map((p) => (
            <TrackedSoftwareRow key={`${p.id}:${p.setVersion}`} product={p} onRemove={setRemoving} />
          ))}
        </ul>
      ) : (
        <p className="hint">Nothing tracked yet.</p>
      )}

      <UnconnectedSoftware folder={folder} />

      {suggestions.length > 0 && (
        <div className="stack tight">
          <h3>Found in the project and on this computer</h3>
          <ul className="list-box" aria-label="Suggested software">
            {suggestions.map((s) => (
              <li key={s.id}>
                <span className="grow">
                  <span className="clip">
                    {s.name} {s.version && <span className="mono hint">{s.version}</span>}
                  </span>
                  <span className="hint clip">
                    {[s.projects.includes(folder.id) && "Named in the project's files", s.place && `Found on this computer as ${s.place}`]
                      .filter(Boolean)
                      .join(" · ")}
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

      {removing && (
        <Confirm
          title={`Stop tracking ${removing.name} in ${folder.name}?`}
          body="Its risks leave the project. When no other project tracks it, the vendor feed added with it is removed from your sources too. You can track it again later."
          action="Stop tracking"
          onConfirm={() => run(api.untrackSoftware(folder.id, removing.id))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  );
}
