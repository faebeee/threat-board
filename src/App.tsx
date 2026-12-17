import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, useBoard } from "./api";
import { Advisories } from "./Advisories";
import { Board } from "./Board";
import { News } from "./News";
import { Sources } from "./Sources";
import { ago, plural } from "./ui";

type View = "board" | "advisories" | "news" | "sources";
const VIEWS: { id: View; label: string }[] = [
  { id: "board", label: "Board" },
  { id: "advisories", label: "Advisories" },
  { id: "news", label: "News" },
  { id: "sources", label: "Sources" },
];

export default function App() {
  const { board, progress } = useBoard();
  const [view, setView] = useState<View>("board");
  const [scope, setScope] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [, tick] = useState(0);

  // Keeps "5 minutes ago" honest while the window stays open.
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  if (!board) return <p className="loading">Opening the board…</p>;

  const folder = board.folders.find((f) => f.id === scope) ?? null;
  const act = (id?: string) => board.packages.filter((p) => p.tier === "act" && (!id || p.folderId === id)).length;

  async function addFolders() {
    setError("");
    const picked = await open({ directory: true, multiple: true, title: "Choose folders to monitor" });
    for (const path of picked ?? []) {
      try {
        const id = await api.addFolder(path);
        if (picked!.length === 1) {
          setScope(id);
          setView("board");
        }
      } catch (e) {
        setError(String(e));
      }
    }
  }

  return (
    <div className="app">
      <nav className="rail" aria-label="Main">
        <ul className="views">
          {VIEWS.map((v) => (
            <li key={v.id}>
              <button type="button" aria-current={view === v.id ? "page" : undefined} onClick={() => setView(v.id)}>
                {v.label}
                {v.id === "sources" && board.sources.some((s) => s.enabled && s.error) && (
                  <span className="alert-dot" role="img" aria-label="A source has a problem" />
                )}
              </button>
            </li>
          ))}
        </ul>

        <div className="folders">
          <h2>Folders</h2>
          <ul>
            {board.folders.length > 1 && (
              <li>
                <button type="button" aria-pressed={!folder} onClick={() => setScope(null)}>
                  <span className="clip">All folders</span>
                </button>
              </li>
            )}
            {board.folders.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  title={f.path}
                  aria-pressed={folder?.id === f.id}
                  onClick={() => setScope(folder?.id === f.id ? null : f.id)}
                >
                  <span className="clip">{f.name}</span>
                  {act(f.id) > 0 && (
                    <span className="count" aria-label={`${act(f.id)} need action`}>
                      {act(f.id)}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="add" onClick={addFolders}>
            Add folder
          </button>
        </div>

        <div className="status">
          <p role="status">{progress ? `${progress}…` : `Checked ${ago(board.lastCheck)}`}</p>
          <button type="button" disabled={!!progress} onClick={() => api.refresh()}>
            Check now
          </button>
        </div>
      </nav>

      <main>
        {(error || board.errors.length > 0) && (
          <div className="problems" role="alert">
            <p>
              <strong>{error ? "The folder was not added" : `${plural(board.errors.length, "problem")} in the last check`}</strong>
            </p>
            {(error ? [error] : board.errors).map((e) => (
              <p key={e}>{e}</p>
            ))}
            {error && (
              <button type="button" onClick={() => setError("")}>
                Close
              </button>
            )}
          </div>
        )}
        {view === "board" && <Board key={folder?.id ?? "all"} board={board} folder={folder} busy={!!progress} onAdd={addFolders} />}
        {view === "advisories" && <Advisories board={board} folder={folder} />}
        {view === "news" && <News board={board} folder={folder} onSources={() => setView("sources")} />}
        {view === "sources" && <Sources board={board} />}
      </main>
    </div>
  );
}
