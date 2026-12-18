// Applies a fix on a new git branch and shows how it went.
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { api, type FixPlan, type FixRun, type Snapshot } from "./api";
import { Icon, ago, useCopy } from "./ui";

/** The saved run, kept up to date with live events while it is running. */
function useRun(board: Snapshot, target: string): FixRun | undefined {
  const saved = board.fixes.find((f) => f.target === target);
  const [live, setLive] = useState<FixRun>();
  useEffect(() => {
    const off = listen<FixRun>("fix", (e) => e.payload.target === target && setLive(e.payload));
    return () => void off.then((f) => f());
  }, [target]);
  return live && saved && live.id === saved.id ? live : saved;
}

export function FixPanel({ board, target }: { board: Snapshot; target: string }) {
  const [plan, setPlan] = useState<FixPlan | null>(null);
  const [tests, setTests] = useState(true);
  const [error, setError] = useState("");
  const run = useRun(board, target);
  const copy = useCopy();
  useEffect(() => {
    let current = true;
    api.fixPlan(target).then(
      (p) => current && setPlan(p),
      (e) => current && setError(String(e)),
    );
    return () => void (current = false);
  }, [target]);

  if (!plan) return error ? <p className="hint">{error}</p> : null;
  const busy = run?.status === "running";
  const other = !busy && board.fixes.some((f) => f.status === "running");

  async function start() {
    setError("");
    await api.startFix(target, tests && !!plan?.tests).catch((e) => setError(String(e)));
  }

  return (
    <section className="stack tight" aria-labelledby="apply-h">
      <h2 id="apply-h" className="section-label">
        Apply the fix
      </h2>
      {plan.command ? (
        <div className="cmd">
          <code>{plan.command}</code>
          <button className="btn small" onClick={() => copy(plan.command!)}>
            Copy
          </button>
        </div>
      ) : (
        plan.steps.map((s) => <p key={s}>{s}</p>)
      )}
      {plan.blocked ? (
        <p className="hint">{plan.blocked}.</p>
      ) : (
        <>
          <p className="hint">
            Situation Board can do this on a new git branch. It works in a temporary copy, so your files and your current branch stay as they are, and nothing is pushed.
          </p>
          {plan.tests && (
            <label className="check-row">
              <input type="checkbox" checked={tests} disabled={busy} onChange={(e) => setTests(e.target.checked)} />
              <span>
                Then install the packages and run <span className="mono">{plan.tests}</span>
              </span>
            </label>
          )}
          <div className="inline-form">
            {busy ? (
              <button className="btn" onClick={() => api.stopFix(run.id)}>
                Stop
              </button>
            ) : (
              <button className="btn primary" onClick={start} disabled={other}>
                {run ? "Apply again on a new branch" : "Apply on a new branch"}
              </button>
            )}
          </div>
          {other && <p className="hint">Another fix is still running.</p>}
        </>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}.
        </p>
      )}
      {run && <Run run={run} />}
    </section>
  );
}

const LOOK: Record<FixRun["status"], { icon: "check" | "alert" | "refresh"; color: string }> = {
  running: { icon: "refresh", color: "var(--muted)" },
  done: { icon: "check", color: "var(--accent)" },
  passed: { icon: "check", color: "var(--accent)" },
  failed: { icon: "alert", color: "var(--high)" },
  error: { icon: "alert", color: "var(--crit)" },
};

function Run({ run }: { run: FixRun }) {
  const copy = useCopy();
  const show = `git switch ${run.branch}`;
  return (
    <div className="fix-run" role="status">
      <span className="what">
        <Icon name={LOOK[run.status].icon} color={LOOK[run.status].color} />
        <span>
          {run.message || "Starting"}
          {run.status === "running" ? "…" : "."} {run.finished > 0 && <span className="muted">{ago(run.finished)}</span>}
        </span>
      </span>
      {run.branch && run.status !== "running" && (
        <div className="cmd">
          <code>{show}</code>
          <button className="btn small" onClick={() => copy(show)}>
            Copy
          </button>
        </div>
      )}
      {run.log && (
        <details open={run.status === "failed" || run.status === "error"}>
          <summary>Output</summary>
          <pre>{run.log}</pre>
        </details>
      )}
    </div>
  );
}
