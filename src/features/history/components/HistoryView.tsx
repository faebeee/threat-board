import { useState, type FormEvent } from "react";
import { api, useSnapshot, type ExposureAnswer } from "@/shared/api";
import { describeHistory } from "@/shared/lib/folders";
import { Panel, useAction } from "@/shared/ui";
import { ECOSYSTEMS, EMPTY_FORM, toQuery, type ExposureForm } from "../model/history";
import { ExposureResults } from "./ExposureResults";

/**
 * The exposure history screen: when a package turns out to be malicious, find out whether any project ever had
 * one of its versions in a lockfile, and when. Malicious versions from GitHub's list are also checked by themselves
 * and appear under Other risks.
 */
export function HistoryView() {
  const { folders, histories } = useSnapshot();
  const run = useAction();
  const [form, setForm] = useState<ExposureForm>(EMPTY_FORM);
  const [answer, setAnswer] = useState<ExposureAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (part: Partial<ExposureForm>) => setForm((f) => ({ ...f, ...part }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    run(
      api
        .exposure(toQuery(form))
        .then(setAnswer)
        .finally(() => setBusy(false)),
    );
  };

  return (
    <div className="board history">
      <Panel>
        <Panel.Header>
          <Panel.Title>Was a package ever installed?</Panel.Title>
        </Panel.Header>
        <Panel.Body className="padded stack">
          <p className="hint narrow">
            Searches the lockfiles of every project as far back as its git history goes, on the current branch, and the changes not committed yet.
          </p>
          <form className="history-form" onSubmit={submit}>
            <label className="field">
              <span>Package</span>
              <input required value={form.name} placeholder="event-stream" onChange={(e) => set({ name: e.target.value })} />
            </label>
            <label className="field">
              <span>Ecosystem</span>
              <select value={form.ecosystem} onChange={(e) => set({ ecosystem: e.target.value })}>
                <option value="">Any</option>
                {ECOSYSTEMS.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Versions</span>
              <input value={form.versions} placeholder="Any, 3.3.6, or >= 1.0, < 1.4.2" onChange={(e) => set({ versions: e.target.value })} />
            </label>
            <label className="field">
              <span>From</span>
              <input type="date" value={form.from} onChange={(e) => set({ from: e.target.value })} />
            </label>
            <label className="field">
              <span>To</span>
              <input type="date" value={form.to} onChange={(e) => set({ to: e.target.value })} />
            </label>
            <button className="btn primary" type="submit" disabled={busy}>
              {busy ? "Searching…" : "Search history"}
            </button>
          </form>
          {answer && <ExposureResults answer={answer} />}
          <div className="stack tight">
            <h3 className="hint">How far back each project goes</h3>
            <ul className="history-coverage">
              {folders.map((f) => (
                <li key={f.id} className="hint">
                  <strong>{f.name}</strong>: {describeHistory(histories.find((h) => h.folderId === f.id)) || "Not read yet"}
                </li>
              ))}
            </ul>
          </div>
        </Panel.Body>
      </Panel>
    </div>
  );
}
