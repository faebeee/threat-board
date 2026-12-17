import { useState } from "react";
import type { Folder, Snapshot } from "./api";
import { Choice, ExternalLink, Search, SEVERITY, ago } from "./ui";

type Filter = "all" | "installed" | "affected";

export function Advisories({ board, folder }: { board: Snapshot; folder: Folder | null }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [malware, setMalware] = useState(false);
  const [query, setQuery] = useState("");
  const names = (ids: string[]) => ids.map((id) => board.folders.find((f) => f.id === id)?.name).filter(Boolean).join(", ");

  const q = query.trim().toLowerCase();
  const rows = board.advisories.filter((a) => {
    const here = a.status !== "none" && (!folder || a.folders.includes(folder.id));
    if (filter === "affected" && !(here && a.status === "affected")) return false;
    if (filter === "installed" && !here) return false;
    if (a.kind === "malware" && !malware && !here) return false;
    return !q || `${a.id} ${a.cve} ${a.summary} ${a.description} ${a.packages.join(" ")}`.toLowerCase().includes(q);
  });

  return (
    <section className="stream">
      <header>
        <h1>Advisories</h1>
        <p>The newest entries from GitHub's advisory database and CISA's list of exploited vulnerabilities, compared with your folders.</p>
      </header>
      <div className="tools">
        <Choice
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "installed", label: "Packages you use" },
            { value: "affected", label: "Affects you" },
          ]}
        />
        <Search label="Find an advisory" value={query} onChange={setQuery} />
        <label>
          <input type="checkbox" checked={malware} onChange={(e) => setMalware(e.target.checked)} /> Include malicious packages
        </label>
      </div>
      <ul className="entries">
        {rows.map((a) => (
          <li key={a.id} data-status={a.status}>
            <div className="meta">
              <span className="sev" data-hot={a.exploited || undefined}>
                {a.exploited ? "Exploited" : a.kind === "malware" ? "Malware" : SEVERITY[a.severity]}
              </span>
              <span>{ago(a.published)}</span>
            </div>
            <div>
              <p className="title">
                <ExternalLink href={a.url}>{a.summary}</ExternalLink>
              </p>
              {a.description && <p className="summary">{a.description}</p>}
              <p className="quiet">
                {a.cve ?? a.id}
                {a.packages.length > 0 && ` in ${a.packages.slice(0, 4).join(", ")}`}
                {a.packages.length > 4 && ` and ${a.packages.length - 4} more`}
              </p>
              {a.status === "affected" && <p className="hit">Affects {names(a.folders)}</p>}
              {a.status === "installed" && <p className="near">Installed in {names(a.folders)}, in a version that is not affected</p>}
            </div>
          </li>
        ))}
      </ul>
      {rows.length === 0 && (
        <p className="quiet pad">
          {board.advisories.length === 0
            ? "Nothing loaded yet. Choose Check now to load the newest advisories."
            : filter === "all"
              ? "No advisories match your search."
              : "None of the newest advisories match. Older ones that affect you are on the Board."}
        </p>
      )}
    </section>
  );
}
