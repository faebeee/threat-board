/**
 * Demo mode: the app shows a made-up board (`demoData.ts`) instead of your projects, so you can take screenshots
 * without showing your code. It only changes what the frontend reads: the backend keeps checking your projects as
 * usual, and every command that would change something is refused while demo mode is on.
 */
import { useSyncExternalStore } from "react";
import {
  demoAgentPrompt,
  demoBriefing,
  demoBriefings,
  demoExposure,
  demoFixPlan,
  demoInventory,
  demoRepos,
  demoSnapshot,
  demoSummaryModels,
  demoThreatHistory,
  demoTrends,
} from "./demoData";
import type { ExposureQuery, PromptScope } from "./types";

const KEY = "demo";
const listeners = new Set<() => void>();

/** Whether demo mode is on. It is remembered between restarts. */
export const isDemo = (): boolean => localStorage.getItem(KEY) === "on";

/** Turns demo mode on or off; the board reloads at once. */
export function setDemo(on: boolean): void {
  if (on) localStorage.setItem(KEY, "on");
  else localStorage.removeItem(KEY);
  for (const listener of listeners) listener();
}

/** Calls `handler` whenever demo mode is turned on or off, until the returned function is called. */
export function onDemoChange(handler: () => void): () => void {
  listeners.add(handler);
  return () => void listeners.delete(handler);
}

/** Whether demo mode is on, for components that show it; they render again when it changes. */
export function useDemo(): boolean {
  return useSyncExternalStore(onDemoChange, isDemo);
}

/** Why a command that changes something does nothing in demo mode. */
export const DEMO_REFUSAL = "Demo data is shown, so nothing was changed. Turn off demo data under Settings, Appearance to work with your projects.";

/** Commands that change nothing worth refusing: they simply do nothing in demo mode. */
const HARMLESS = new Set(["refresh", "mark_seen"]);

/** Answers a backend command from the demo data: reads get demo answers, changes are refused. */
export function demoInvoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const now = Math.floor(Date.now() / 1000);
  const answer = (value: unknown) => Promise.resolve(value as T);
  switch (command) {
    case "snapshot":
      return answer(demoSnapshot(now));
    case "inventory":
      return answer(demoInventory());
    case "threat_history":
      return answer(demoThreatHistory(now));
    case "trends":
      return answer(demoTrends());
    case "briefings":
      return answer(demoBriefings(now, typeof args.query === "string" ? args.query : ""));
    case "briefing":
      return answer(demoBriefing(now, String(args.id)));
    case "exposure":
      return answer(demoExposure(now, args.query as ExposureQuery));
    case "fix_plan":
      return answer(demoFixPlan(String(args.target)));
    case "agent_prompt":
      return answer(demoAgentPrompt(String(args.folderId), args.scope as PromptScope));
    case "summary_models":
      return answer(demoSummaryModels());
    case "github_repos":
      return answer(demoRepos(now));
    default:
      // Like the backend, whose commands reject with their message as a string.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- see above
      return HARMLESS.has(command) ? answer(undefined) : Promise.reject(DEMO_REFUSAL);
  }
}
