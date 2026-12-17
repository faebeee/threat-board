import { useState } from "react";
import type { Folder, Snapshot } from "./api";
import { Choice, ExternalLink, Search, ago } from "./ui";

export function News({ board, folder, onSources }: { board: Snapshot; folder: Folder | null; onSources: () => void }) {
  const [filter, setFilter] = useState<"all" | "yours">("all");
  const [source, setSource] = useState("");
  const [query, setQuery] = useState("");
  const names = (ids: string[]) => ids.map((id) => board.folders.find((f) => f.id === id)?.name).filter(Boolean).join(", ");

  const q = query.trim().toLowerCase();
  const rows = board.news
    .map((n) => ({ ...n, mentions: n.mentions.filter((m) => !folder || m.folders.includes(folder.id)) }))
    .filter(
      (n) =>
        (filter === "all" || n.mentions.length > 0) &&
        (!source || n.sourceId === source) &&
        (!q || `${n.title} ${n.summary} ${n.cves.join(" ")}`.toLowerCase().includes(q)),
    );

  return (
    <section className="stream">
      <header>
        <h1>News</h1>
        <p>Reports from your sources. Items that name a CVE or package found in your folders are marked.</p>
      </header>
      <div className="tools">
        <Choice
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "yours", label: "Mentions your code" },
          ]}
        />
        <Search label="Find in news" value={query} onChange={setQuery} />
        <select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sources</option>
          {board.sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button type="button" onClick={onSources}>
          Add source
        </button>
      </div>
      <ul className="entries">
        {rows.map((n) => (
          <li key={n.id} data-status={n.mentions.some((m) => m.finding) ? "affected" : n.mentions.length ? "installed" : "none"}>
            <div className="meta">
              <span>{board.sources.find((s) => s.id === n.sourceId)?.name}</span>
              <span>{ago(n.published)}</span>
            </div>
            <div>
              <p className="title">
                <ExternalLink href={n.url}>{n.title}</ExternalLink>
              </p>
              {n.summary && <p className="summary">{n.summary}</p>}
              {n.mentions.map((m) => (
                <p key={m.label} className={m.finding ? "hit" : "near"}>
                  {m.finding ? `${m.label} affects ${names(m.folders)}` : `Mentions ${m.label}, installed in ${names(m.folders)}`}
                </p>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {rows.length === 0 && (
        <p className="quiet pad">
          {board.news.length === 0 ? "No news loaded yet. Choose Check now, or add a source." : "No news items match these filters."}
        </p>
      )}
    </section>
  );
}
