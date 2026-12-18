import type { FixRun } from "@/shared/api";
import { CommandBox, Icon, type IconName } from "@/shared/ui";
import { ago } from "@/shared/lib/format";

const LOOK: Record<FixRun["status"], { icon: IconName; color: string }> = {
  running: { icon: "refresh", color: "var(--muted)" },
  done: { icon: "check", color: "var(--accent)" },
  passed: { icon: "check", color: "var(--accent)" },
  failed: { icon: "alert", color: "var(--high)" },
  error: { icon: "alert", color: "var(--crit)" },
};

/** How a fix run went, how to switch to its branch, and its output. The output opens by itself when something failed. */
export function FixRunStatus({ run }: { run: FixRun }) {
  const switchCommand = `git switch ${run.branch}`;
  const failed = run.status === "failed" || run.status === "error";
  return (
    <div className="fix-run" role="status">
      <span className="what">
        <Icon name={LOOK[run.status].icon} color={LOOK[run.status].color} />
        <span>
          {run.message || "Starting"}
          {run.status === "running" ? "…" : "."} {run.finished > 0 && <span className="muted">{ago(run.finished)}</span>}
        </span>
      </span>
      {run.branch && run.status !== "running" && <CommandBox command={switchCommand} />}
      {run.log && (
        <details open={failed}>
          <summary>Output</summary>
          <pre>{run.log}</pre>
        </details>
      )}
    </div>
  );
}
