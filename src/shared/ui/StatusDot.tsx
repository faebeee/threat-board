export type DotState = "ok" | "warn" | "error" | "off" | "degraded";

/** A small status dot: green, amber, red, or dashed when off. */
export function StatusDot({ state }: { state?: DotState }) {
  return <span className="dot" data-state={state} />;
}
