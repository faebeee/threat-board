import { useState } from "react";
import { api, type Finding, type Folder, type PackageRow, type Snapshot, type Tier } from "./api";
import { Confirm, ExternalLink, Search, SEVERITY, ago, plural } from "./ui";

const TIERS: { id: Tier; label: string; hint: string }[] = [
  { id: "act", label: "Act now", hint: "Exploited, malicious, or critical in code you use" },
  { id: "used", label: "In your code", hint: "Packages you import or depend on directly" },
  { id: "indirect", label: "Indirect", hint: "Only needed by another dependency" },
  { id: "dev", label: "Development only", hint: "Not part of what you ship, or only a maintenance notice" },
];

const REASONS = ["Our code doesn't reach it", "Already mitigated", "Accepted risk", "Wrong match"];

export function Board(props: { board: Snapshot; folder: Folder | null; busy: boolean; onAdd: () => void }) {
  const { board, folder, busy } = props;
  const [tier, setTier] = useState<Tier | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  if (board.folders.length === 0) {
    return (
      <section className="empty">
        <h1>Add a folder to see which vulnerabilities reach your code</h1>
        <p>
          Situation Board reads the lockfiles in a folder, checks every installed version against published advisories, and
          looks for the places where your code imports an affected package. It checks again when a lockfile changes.
        </p>
        <button type="button" className="primary" onClick={props.onAdd}>
          Add folder
        </button>
        <p className="quiet">
          Package names and versions are sent to the OSV database, including names of private packages in your lockfiles.
          Your source code never leaves this computer.
        </p>
      </section>
    );
  }

  const scoped = board.packages.filter((p) => !folder || p.folderId === folder.id);
  const open = scoped.filter((p) => p.tier !== "dismissed");
  const count = (t: Tier) => scoped.filter((p) => p.tier === t).length;
  const q = query.trim().toLowerCase();
  const rows = scoped.filter(
    (p) =>
      (tier ? p.tier === tier : p.tier !== "dismissed") &&
      (!q ||
        p.name.toLowerCase().includes(q) ||
        p.advisories.some((a) => `${a.id} ${a.cve} ${a.summary}`.toLowerCase().includes(q))),
  );
  const current = rows.find((p) => p.key === selected) ?? rows[0];

  const folders = folder ? [folder] : board.folders;
  const total = folders.reduce((n, f) => n + f.packageCount, 0);
  const unchecked = folders.reduce((n, f) => n + f.unchecked, 0);
  const act = count("act");

  let headline = `${plural(act, "package needs", "packages need")} action`;
  if (act === 0) headline = open.length ? "Nothing needs action right now" : "No known vulnerabilities";
  if (total === 0) headline = busy ? "Scanning…" : "No packages found";
  else if (unchecked > 0 && act === 0) headline = busy ? "Checking packages…" : "Not fully checked yet";

  return (
    <section className="board">
      <header>
        <h1>{headline}</h1>
        <p>
          {plural(open.length, "package")} with known vulnerabilities, out of {total.toLocaleString("en")} installed
          {folder ? ` in ${folder.name}` : ` across ${plural(folders.length, "folder")}`}.
          {unchecked > 0 && ` ${plural(unchecked, "package is", "packages are")} not checked yet.`}
        </p>
      </header>

      {folder && <FolderDetails folder={folder} />}

      {open.length > 0 && (
        <div className="band" role="group" aria-label="Filter by relevance">
          {TIERS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-tier={t.id}
              title={t.hint}
              aria-pressed={tier === t.id}
              disabled={count(t.id) === 0}
              style={{ flexGrow: count(t.id) }}
              onClick={() => setTier(tier === t.id ? null : t.id)}
            >
              <span className="n">{count(t.id)}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      )}

      {scoped.length > 0 && (
        <div className="split">
          <div className="list">
            <div className="tools">
              <Search label="Find a package or CVE" value={query} onChange={setQuery} />
              {(count("dismissed") > 0 || tier === "dismissed") && (
                <button type="button" aria-pressed={tier === "dismissed"} onClick={() => setTier(tier === "dismissed" ? null : "dismissed")}>
                  {count("dismissed")} dismissed
                </button>
              )}
            </div>
            <ul>
              {rows.map((p) => (
                <li key={p.key}>
                  <button type="button" data-tier={p.tier} aria-current={p === current || undefined} onClick={() => setSelected(p.key)}>
                    <span className="name">{p.name}</span>
                    <span className="sev">{p.malware ? "Malware" : p.exploited ? "Exploited" : SEVERITY[p.severity]}</span>
                    <span className="why">{p.reason}</span>
                    {!folder && <span className="where">{board.folders.find((f) => f.id === p.folderId)?.name}</span>}
                  </button>
                </li>
              ))}
            </ul>
            {rows.length === 0 && <p className="quiet pad">No packages match. Clear the search or the filter above.</p>}
          </div>
          {current && <Detail key={current.key} row={current} folder={board.folders.find((f) => f.id === current.folderId)!} />}
        </div>
      )}
    </section>
  );
}

function FolderDetails({ folder }: { folder: Folder }) {
  const [removing, setRemoving] = useState(false);
  const warnings = folder.lockfiles.filter((l) => l.warning).length + folder.uncovered.length;
  return (
    <>
      {folder.error && <p className="warn">{folder.error}. Showing the last successful scan.</p>}
      {/* Open by default when part of the folder is not covered, so a short list is not mistaken for a safe one. */}
      <details className="coverage" open={warnings > 0}>
        <summary>
          {plural(folder.lockfiles.length, "lockfile")} scanned {ago(folder.lastScan)}
          {warnings > 0 && `, ${plural(warnings, "gap")} in coverage`}
        </summary>
        <ul>
          {folder.lockfiles.map((l) => (
            <li key={l.path}>
              {l.path} <span className="quiet">{plural(l.packageCount, "package")}</span>
              {l.warning && <span className="warn">{l.warning}</span>}
            </li>
          ))}
          {folder.uncovered.map((m) => (
            <li key={m}>
              {m} <span className="warn">No supported lockfile, so its dependencies are not checked</span>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setRemoving(true)}>
          Stop monitoring this folder
        </button>
      </details>
      {removing && (
        <Confirm
          title={`Stop monitoring ${folder.name}?`}
          body="Its findings and the advisories you dismissed for it are removed from the board. The folder itself is not touched."
          action="Stop monitoring"
          onConfirm={() => api.removeFolder(folder.id)}
          onClose={() => setRemoving(false)}
        />
      )}
    </>
  );
}

function Detail({ row, folder }: { row: PackageRow; folder: Folder }) {
  const versions = [...new Set(row.installs.map((i) => i.version))];
  const lockfiles = [...new Set(row.installs.map((i) => i.lockfile))];
  const open = row.advisories.filter((a) => !a.dismissed);
  const dismissed = row.advisories.filter((a) => a.dismissed);
  return (
    <article className="detail" data-tier={row.tier} aria-label={row.name}>
      <h2>{row.name}</h2>
      <p className="verdict">{row.reason}.</p>

      <dl>
        <dt>Installed</dt>
        <dd>
          {versions.join(", ")}{" "}
          <span className="quiet">
            in {folder.name}, {lockfiles.join(", ")}
          </span>
        </dd>
        <dt>Fix</dt>
        <dd>
          {row.malware ? "Remove this package" : row.fix ? `Update to ${row.fix} or later` : "No fixed version published yet"}
          {row.fix && row.unfixed > 0 && <span className="quiet"> {plural(row.unfixed, "advisory has", "advisories have")} no fix yet</span>}
          {row.fix && !row.direct && !row.malware && (
            <span className="quiet"> You don't depend on it directly, so update the package that brings it in or override the version</span>
          )}
        </dd>
        <dt>Imported</dt>
        <dd>
          {row.importCount > 0 ? (
            <>
              In {plural(row.importCount, "file")}
              <ul className="imports">
                {row.imports.map((i) => (
                  <li key={i.path}>
                    <button type="button" className="link" title="Show in Finder" onClick={() => api.reveal(folder.id, i.path)}>
                      {i.path}:{i.line}
                    </button>
                    {i.test && <span className="quiet"> test</span>}
                  </li>
                ))}
              </ul>
              {row.importCount > row.imports.length && <span className="quiet">and {row.importCount - row.imports.length} more</span>}
            </>
          ) : row.traceable ? (
            <>
              No import found <span className="quiet">in this folder's source files. It may still run as a tool or through another package</span>
            </>
          ) : (
            <span className="quiet">Imports can't be traced for {row.ecosystem} packages</span>
          )}
        </dd>
      </dl>

      {open.length > 0 && (
        <div className="all">
          <h3>{plural(open.length, "advisory", "advisories")}</h3>
          {open.length > 1 && <Dismiss label="Dismiss all" row={row} ids={open.map((a) => a.id)} />}
        </div>
      )}
      <ul className="findings">
        {open.map((a) => (
          <FindingItem key={a.id} a={a} row={row} />
        ))}
      </ul>
      {dismissed.length > 0 && (
        <>
          <h3>Dismissed</h3>
          <ul className="findings">
            {dismissed.map((a) => (
              <FindingItem key={a.id} a={a} row={row} />
            ))}
          </ul>
        </>
      )}
    </article>
  );
}

/** Dismissing asks for a reason, so the list stays explainable later. It can be restored at any time. */
function Dismiss({ label, name, row, ids }: { label: string; name?: string; row: PackageRow; ids: string[] }) {
  return (
    <select
      aria-label={name ? `${label} ${name}` : label}
      value=""
      onChange={(e) => api.setDismissed(row.key, ids, e.target.value)}
    >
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
      <p className="title">
        <ExternalLink href={`https://osv.dev/vulnerability/${a.id}`}>{a.cve ?? a.id}</ExternalLink> {a.summary}
      </p>
      {a.kev && (
        <p className="kev">
          Exploited in attacks, listed by CISA on {a.kev.added}
          {a.kev.ransomware && ". Used in ransomware campaigns"}
        </p>
      )}
      <p className="quiet">{facts.join(", ")}</p>
      {a.dismissed ? (
        <p className="quiet">
          {a.dismissed}.{" "}
          <button type="button" className="link" onClick={() => api.setDismissed(row.key, [a.id], null)}>
            Restore
          </button>
        </p>
      ) : (
        <Dismiss label="Dismiss" name={a.cve ?? a.id} row={row} ids={[a.id]} />
      )}
    </li>
  );
}
