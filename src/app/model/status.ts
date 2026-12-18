import type { Snapshot } from "@/shared/api";
import type { DotState } from "@/shared/ui";
import { plural, short } from "@/shared/lib/format";

/** Monitoring, checking right now, or some sources failing. */
export type LiveState = "ok" | "busy" | "degraded";

/** The state of the LIVE mark in the title bar. */
export function liveState(snapshot: Snapshot, busy: boolean): LiveState {
  if (busy) return "busy";
  const failing = snapshot.sources.some((s) => s.enabled && s.error) || snapshot.errors.length > 0;
  return failing ? "degraded" : "ok";
}

export interface SourceHealth {
  advisories: DotState;
  feeds: { state: DotState; text: string };
  x: { state: DotState; text: string };
}

/** The state of each kind of source, for the status bar. */
export function sourceHealth(snapshot: Snapshot): SourceHealth {
  const rss = snapshot.sources.filter((s) => s.kind === "rss" && s.enabled);
  const failing = rss.filter((s) => s.error).length;
  const x = snapshot.sources.filter((s) => s.kind === "x" && s.enabled);
  const lastRss = Math.max(0, ...rss.map((s) => s.lastFetch));
  return {
    advisories: snapshot.errors.some((e) => /OSV|GitHub|CISA/.test(e)) ? "warn" : snapshot.lastCheck ? "ok" : "off",
    feeds: {
      state: rss.length === 0 ? "off" : failing ? (failing === rss.length ? "error" : "warn") : "ok",
      text: rss.length === 0 ? "off" : failing ? `${failing} of ${rss.length} failing` : `${plural(rss.length, "feed")} · ${short(lastRss)}`,
    },
    x: {
      state: x.length === 0 ? "off" : !snapshot.hasXToken || x.some((s) => s.error) ? "warn" : "ok",
      text: x.length === 0 ? "X off" : snapshot.hasXToken ? `X · ${plural(x.length, "search", "searches")}` : "X · needs token",
    },
  };
}
