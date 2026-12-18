import type { LiveState } from "../model/status";

const LIVE_TEXT: Record<LiveState, string> = { ok: "LIVE", busy: "CHECKING", degraded: "DEGRADED" };

/** The pulsing LIVE mark: monitoring, checking right now, or some sources failing. */
export function LiveIndicator({ state }: { state: LiveState }) {
  return (
    <span className="live" data-state={state} title={state === "degraded" ? "Some sources could not be read" : "Monitoring"}>
      <span className="dot" />
      {LIVE_TEXT[state]}
    </span>
  );
}
