import { useId, useState } from "react";
import { api, useSnapshot } from "@/shared/api";
import { CommandBox, useAction } from "@/shared/ui";
import { errorText } from "@/shared/lib/format";
import { FixRunStatus } from "./FixRunStatus";
import { useFixPlan } from "../hooks/useFixPlan";
import { useFixRun } from "../hooks/useFixRun";

export interface FixPanelProps {
  /** Key of the package row or risk to fix. */
  target: string;
}

/**
 * "Apply the fix": the command to run by hand, and a button that makes the change on a new git branch
 * in a temporary copy, optionally running the tests. Only one fix runs at a time.
 */
export function FixPanel({ target }: FixPanelProps) {
  const { fixes } = useSnapshot();
  const { plan, error: planError } = useFixPlan(target);
  const run = useFixRun(fixes, target);
  const action = useAction();
  const [tests, setTests] = useState(true);
  const [error, setError] = useState("");
  const headingId = useId();

  if (!plan) return planError ? <p className="hint">{planError}</p> : null;
  const busy = run?.status === "running";
  const otherRunning = !busy && fixes.some((f) => f.status === "running");

  async function start() {
    setError("");
    try {
      await api.startFix(target, tests && !!plan?.tests);
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <section className="stack tight" aria-labelledby={headingId}>
      <h2 id={headingId} className="section-label">
        Apply the fix
      </h2>
      {plan.command ? <CommandBox command={plan.command} /> : plan.steps.map((s) => <p key={s}>{s}</p>)}
      {plan.blocked ? (
        <p className="hint">{plan.blocked}.</p>
      ) : (
        <>
          <p className="hint">
            Situation Board can do this on a new git branch. It works in a temporary copy, so your files and your current branch stay as they are, and nothing
            is pushed.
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
              <button className="btn" onClick={() => action(api.stopFix(run.id))}>
                Stop
              </button>
            ) : (
              <button className="btn primary" onClick={() => void start()} disabled={otherRunning}>
                {run ? "Apply again on a new branch" : "Apply on a new branch"}
              </button>
            )}
          </div>
          {otherRunning && <p className="hint">Another fix is still running.</p>}
        </>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}.
        </p>
      )}
      {run && <FixRunStatus run={run} />}
    </section>
  );
}
