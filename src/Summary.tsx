// The daily summary, written by a model on this computer.
import { useEffect, useState } from "react";
import { api, type Settings, type Snapshot, type SummaryModels } from "./api";
import { Icon, ago } from "./ui";

export function DailySummary({ board, onOpen }: { board: Snapshot; onOpen: (link: string) => void }) {
  const { summary: s, writingSummary: busy, summaryError: error } = board;
  const [open, setOpen] = useState(() => localStorage.getItem("summary") !== "closed");
  if (board.settings.summaryProvider === "off") return null;
  const toggle = () => {
    localStorage.setItem("summary", open ? "closed" : "open");
    setOpen(!open);
  };
  const title = s?.headline || s?.points[0]?.text;
  return (
    <section className="panel daily" aria-labelledby="daily-h">
      <div className="daily-head">
        <h2 id="daily-h" className="section-label">
          Daily summary
        </h2>
        {s && !busy && (
          <span className="hint">
            {s.model ? `Written on this computer by ${s.model}` : "Nothing to summarise"}, {ago(s.at)}
          </span>
        )}
        {busy && (
          <span className="hint" role="status">
            Writing on this computer. A large model can take a few minutes…
          </span>
        )}
        <span className="spacer" />
        <button className="btn small ghost" onClick={() => api.writeSummary()} disabled={busy}>
          <Icon name="refresh" size={12} /> {s ? "Write again" : "Write now"}
        </button>
        {s && (
          <button className="btn small ghost" aria-expanded={open} aria-controls="daily-body" onClick={toggle}>
            {open ? "Hide" : "Show"}
          </button>
        )}
      </div>
      {error && !busy && <p className="error-text">The summary could not be written. {error}.</p>}
      {!s && !busy && !error && <p className="hint">The first one is written after {board.settings.summaryHour}:00, once your projects are checked.</p>}
      {s && !open && <p className="clip">{title}</p>}
      {s && open && (
        <div id="daily-body" className="daily-body">
          {s.headline && <p className="headline">{s.headline}</p>}
          {s.points.length > 0 && (
            <ul>
              {s.points.map((p) => (
                <li key={p.link}>
                  <span>{p.text}</span>
                  {!/^(service|more):/.test(p.link) && (
                    <button className="link-btn" onClick={() => onOpen(p.link)} aria-label={`Open: ${p.text}`}>
                      Open
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export function SummarySettings({ settings }: { settings: Settings }) {
  const [models, setModels] = useState<SummaryModels | null>(null);
  useEffect(() => {
    void api.summaryModels().then(setModels);
  }, []);
  const set = (change: Partial<Settings>) => api.setSettings({ ...settings, ...change });
  const ollama = settings.summaryProvider === "ollama" || (settings.summaryProvider === "auto" && !!models?.appleProblem);
  return (
    <div className="stack tight">
      <h2>Daily summary</h2>
      <p className="hint">
        A short briefing about what affects your projects. The model runs on this computer, and nothing is sent anywhere. Ollama's cloud models are left out for that reason.
      </p>
      <div className="two-col">
        <label className="field">
          <span>Written by</span>
          <select value={settings.summaryProvider} onChange={(e) => set({ summaryProvider: e.target.value as Settings["summaryProvider"] })}>
            <option value="auto">Automatic: Apple Intelligence, or else Ollama</option>
            <option value="apple">Apple Intelligence</option>
            <option value="ollama">Ollama</option>
            <option value="off">Off</option>
          </select>
        </label>
        {settings.summaryProvider !== "off" && (
          <label className="field">
            <span>Not before</span>
            <select value={settings.summaryHour} onChange={(e) => set({ summaryHour: Number(e.target.value) })}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {h}:00
                </option>
              ))}
            </select>
          </label>
        )}
        {ollama && models && models.ollama.length > 0 && (
          <label className="field">
            <span>Ollama model</span>
            <select value={settings.summaryModel} onChange={(e) => set({ summaryModel: e.target.value })}>
              <option value="">First one ({models.ollama[0]})</option>
              {models.ollama.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {models && settings.summaryProvider !== "off" && (
        <p className="hint">
          Apple Intelligence: {models.appleProblem ?? "ready"}. Ollama:{" "}
          {!models.ollamaRunning ? "not running" : models.ollama.length === 0 ? "running, but without a local model" : `${models.ollama.length} local model${models.ollama.length === 1 ? "" : "s"}`}.
        </p>
      )}
    </div>
  );
}
