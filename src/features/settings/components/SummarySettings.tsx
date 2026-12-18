import { useEffect, useState } from "react";
import { api, type Settings, type SummaryModels } from "@/shared/api";
import { useUpdateSettings } from "../hooks/useUpdateSettings";
import { minuteOf, timeOfDay } from "@/shared/lib/time";

/** Where the summary is written, when, and with which Ollama model. Shows whether each model is available. */
export function SummarySettings({ settings }: { settings: Settings }) {
  const [models, setModels] = useState<SummaryModels | null>(null);
  useEffect(() => {
    let current = true;
    api.summaryModels().then(
      (m) => current && setModels(m),
      () => current && setModels({ appleProblem: "could not be checked", ollamaRunning: false, ollama: [] }),
    );
    return () => {
      current = false;
    };
  }, []);
  const set = useUpdateSettings(settings);
  const ollama = settings.summaryProvider === "ollama" || (settings.summaryProvider === "auto" && !!models?.appleProblem);
  return (
    <div className="stack tight">
      <h2>Daily briefing</h2>
      <p className="hint">
        Once a day the app writes down what happened in the 24 hours up to the time below: findings that appeared or were resolved, dependency changes, fixes
        and news. Every briefing is kept under Briefings. A model on this computer can add a short summary; nothing is sent anywhere, so Ollama's cloud models
        are left out.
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
        <label className="field">
          <span>Briefings end at</span>
          <input
            type="time"
            value={timeOfDay(settings.briefingMinute)}
            onChange={(e) => {
              const minute = minuteOf(e.target.value);
              if (minute !== null && minute !== settings.briefingMinute) set({ briefingMinute: minute });
            }}
          />
        </label>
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
          {!models.ollamaRunning
            ? "not running"
            : models.ollama.length === 0
              ? "running, but without a local model"
              : `${models.ollama.length} local model${models.ollama.length === 1 ? "" : "s"}`}
          .
        </p>
      )}
    </div>
  );
}
