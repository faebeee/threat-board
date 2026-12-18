import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { api, useBoard, type Snapshot } from "./api";
import { Board } from "./Board";
import { FirstRun } from "./FirstRun";
import { Radar } from "./Radar";
import { Settings, type SettingsTab } from "./Settings";
import { ThreatMap } from "./ThreatMap";
import { Icon, ToastHost, ago, isMac, plural, short } from "./ui";

type View = "board" | "radar" | "map";

export default function App() {
  return (
    <ToastHost>
      <Shell />
    </ToastHost>
  );
}

function Shell() {
  const { board, progress } = useBoard();
  const [view, setView] = useState<View>("board");
  const [scope, setScope] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const [intelQuery, setIntelQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const [, tick] = useState(0);

  // Keeps "5 minutes ago" honest while the window stays open.
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  async function addPaths(paths: string[]) {
    setError("");
    for (const path of paths) {
      try {
        const id = await api.addFolder(path);
        if (paths.length === 1) setScope(id);
      } catch (e) {
        setError(String(e));
      }
    }
  }

  async function chooseFolders() {
    const picked = await open({ directory: true, multiple: true, title: "Choose project folders to monitor" });
    if (picked?.length) await addPaths(picked);
  }

  // Dropping a folder anywhere on the window adds it.
  const addRef = useRef(addPaths);
  addRef.current = addPaths;
  useEffect(() => {
    const off = getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === "enter" || e.payload.type === "over") setDragging(true);
      else setDragging(false);
      if (e.payload.type === "drop") void addRef.current(e.payload.paths);
    });
    return () => void off.then((f) => f());
  }, []);

  // Keyboard shortcuts from the spec.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (!mod) return;
      if (e.key === "r") {
        e.preventDefault();
        void api.refresh();
      } else if (e.key === ",") {
        e.preventDefault();
        setSettings("projects");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!board) return <p className="loading">Opening the board…</p>;

  const folder = board.folders.find((f) => f.id === scope) ?? (board.folders.length === 1 ? board.folders[0] : null);
  const radarFolder = folder ?? board.folders[0] ?? null;
  const radarState = worstService(board, radarFolder?.id ?? null);

  return (
    <div className="app" data-dragging={dragging || undefined}>
      <header className={`topbar${isMac ? " mac" : ""}`} data-tauri-drag-region onMouseDown={dragWindow}>
        <span className="brand">
          <Icon name="logo" size={18} color="var(--accent)" />
          Situation Board
        </span>
        {board.folders.length > 0 && (
          <>
            <ProjectSwitch board={board} current={folder?.id ?? null} onPick={setScope} onAdd={chooseFolders} onSettings={() => setSettings("projects")} />
            <div className="segmented" role="tablist" aria-label="View">
              <button role="tab" aria-selected={view === "board"} onClick={() => setView("board")}>
                Board
              </button>
              <button role="tab" aria-selected={view === "radar"} onClick={() => setView("radar")}>
                Radar
                {radarState && <span className="dot" data-state={radarState} role="img" aria-label={`A service is ${radarState === "incident" ? "having an incident" : "degraded"}`} />}
              </button>
              <button role="tab" aria-selected={view === "map"} onClick={() => setView("map")}>
                Threat map
              </button>
            </div>
            <ScanMeta board={board} scope={folder?.id ?? null} />
          </>
        )}
        <span className="spacer" data-tauri-drag-region />
        <Live board={board} busy={!!progress} />
        <button className="btn" onClick={() => api.refresh()} disabled={!!progress} title="Check everything now (⌘R)">
          <Icon name="refresh" size={14} />
          {progress ? "Checking…" : "Check now"}
        </button>
        <button className="icon-btn" aria-label="Settings" title="Settings (⌘,)" onClick={() => setSettings("projects")}>
          <Icon name="gear" />
        </button>
      </header>
      {progress && <div className="progress-bar" role="status" aria-label={progress} />}

      {(error || board.errors.length > 0) && (
        <div className="banner" role="alert">
          <strong>{error ? "The folder was not added" : `${plural(board.errors.length, "problem")} in the last check`}</strong>
          {(error ? [error] : board.errors).map((e) => (
            <span key={e}>{e}</span>
          ))}
          {error && (
            <button className="link-btn" onClick={() => setError("")}>
              Dismiss
            </button>
          )}
        </div>
      )}

      <div className="workspace">
        {board.folders.length === 0 ? (
          <FirstRun board={board} onChoose={chooseFolders} />
        ) : view === "map" ? (
          <ThreatMap board={board} scope={folder && board.folders.length > 1 ? folder.id : null} onScope={setScope} />
        ) : view === "board" ? (
          <Board key={folder?.id ?? "all"} board={board} folder={folder} query={intelQuery} onQuery={setIntelQuery} />
        ) : (
          radarFolder && (
            <Radar
              key={radarFolder.id}
              board={board}
              folder={radarFolder}
              scoped={!!folder}
              onIntel={(q) => {
                setIntelQuery(q);
                setScope(radarFolder.id);
                setView("board");
              }}
            />
          )
        )}
      </div>

      <StatusBar board={board} busy={progress} onOpen={setSettings} />
      {settings && <Settings board={board} tab={settings} onTab={setSettings} onClose={() => setSettings(null)} onAdd={chooseFolders} />}
    </div>
  );
}

function dragWindow(e: React.MouseEvent) {
  // Only the bare header drags; its controls keep working.
  if (e.button === 0 && (e.target as HTMLElement).hasAttribute("data-tauri-drag-region")) {
    if (e.detail === 2) void getCurrentWindow().toggleMaximize();
    else void getCurrentWindow().startDragging();
  }
}

function worstService(board: Snapshot, folderId: string | null): "incident" | "degraded" | null {
  const list = board.services.filter((s) => !s.hidden && (!folderId || s.folderId === folderId));
  if (list.some((s) => s.health?.state === "incident")) return "incident";
  if (list.some((s) => s.health?.state === "degraded")) return "degraded";
  return null;
}

function ProjectSwitch(props: { board: Snapshot; current: string | null; onPick: (id: string | null) => void; onAdd: () => void; onSettings: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = props.board.folders.find((f) => f.id === props.current);
  const act = (id: string) => props.board.packages.filter((p) => p.tier === "act" && p.folderId === id).length;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  const pick = (id: string | null) => {
    props.onPick(id);
    setOpen(false);
  };
  return (
    <div className="project-switch" ref={ref}>
      <button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title={current?.path}>
        <strong className="clip">{current ? current.name : "All projects"}</strong>
        {current && <span className="path clip">{current.path.replace(/^\/Users\/[^/]+/, "~")}</span>}
        <Icon name="chevron" size={14} color="var(--muted)" />
      </button>
      {open && (
        <div className="menu" role="menu">
          {props.board.folders.length > 1 && (
            <button role="menuitem" aria-current={!props.current} onClick={() => pick(null)}>
              All projects
            </button>
          )}
          {props.board.folders.map((f) => (
            <button key={f.id} role="menuitem" aria-current={f.id === props.current} onClick={() => pick(f.id)} title={f.path}>
              <span className="clip">{f.name}</span>
              {act(f.id) > 0 && (
                <span className="count" aria-label={`${act(f.id)} need action`}>
                  {act(f.id)}
                </span>
              )}
            </button>
          ))}
          <hr />
          <button role="menuitem" onClick={() => (setOpen(false), props.onAdd())}>
            Add project…
          </button>
          <button role="menuitem" onClick={() => (setOpen(false), props.onSettings())}>
            Project settings…
          </button>
        </div>
      )}
    </div>
  );
}

function ScanMeta({ board, scope }: { board: Snapshot; scope: string | null }) {
  const folders = scope ? board.folders.filter((f) => f.id === scope) : board.folders;
  const pkgs = folders.reduce((n, f) => n + f.packageCount, 0);
  const locks = folders.reduce((n, f) => n + f.lockfiles.length, 0);
  const last = Math.max(...folders.map((f) => f.lastScan), 0);
  return (
    <span className="scan-meta clip" data-tauri-drag-region>
      Scanned {ago(last)} · {plural(pkgs, "dependency", "dependencies")} · {plural(locks, "lockfile")}
    </span>
  );
}

function Live({ board, busy }: { board: Snapshot; busy: boolean }) {
  const failing = board.sources.some((s) => s.enabled && s.error) || board.errors.length > 0;
  const state = busy ? "busy" : failing ? "degraded" : "ok";
  return (
    <span className="live" data-state={state} title={failing ? "Some sources could not be read" : "Monitoring"}>
      <span className="dot" />
      {busy ? "CHECKING" : failing ? "DEGRADED" : "LIVE"}
    </span>
  );
}

function StatusBar({ board, busy, onOpen }: { board: Snapshot; busy: string; onOpen: (t: SettingsTab) => void }) {
  const rss = board.sources.filter((s) => s.kind === "rss" && s.enabled);
  const rssFailing = rss.filter((s) => s.error).length;
  const x = board.sources.filter((s) => s.kind === "x" && s.enabled);
  const svc = board.services.filter((s) => !s.hidden);
  const monitored = svc.filter((s) => s.health);
  const lastRss = Math.max(0, ...rss.map((s) => s.lastFetch));
  return (
    <footer className="statusbar" aria-label="Source status">
      <button onClick={() => onOpen("sources")} title="GitHub advisories, CISA exploited list, OSV">
        <span className="dot" data-state={board.errors.some((e) => /OSV|GitHub|CISA/.test(e)) ? "warn" : board.lastCheck ? "ok" : "off"} />
        Advisories {board.lastCheck ? short(board.lastCheck) : "not loaded"}
      </button>
      <button onClick={() => onOpen("sources")}>
        <span className="dot" data-state={rss.length === 0 ? "off" : rssFailing ? (rssFailing === rss.length ? "error" : "warn") : "ok"} />
        News &amp; Mastodon {rss.length === 0 ? "off" : rssFailing ? `${rssFailing} of ${rss.length} failing` : `${rss.length} feeds · ${short(lastRss)}`}
      </button>
      <button onClick={() => onOpen("sources")}>
        <span className="dot" data-state={x.length === 0 ? "off" : !board.hasXToken || x.some((s) => s.error) ? "warn" : "ok"} />
        {x.length === 0 ? "X off" : board.hasXToken ? `X · ${x.length} searches` : "X · needs token"}
      </button>
      <span className="spacer" />
      <button onClick={() => onOpen("checks")}>
        <span className="dot" data-state={svc.length === 0 ? "off" : busy ? "ok" : "ok"} />
        Service health {svc.length === 0 ? "· nothing on the radar" : `· ${monitored.length} of ${svc.length} monitored · ${short(board.lastHealth)}`}
      </button>
    </footer>
  );
}
