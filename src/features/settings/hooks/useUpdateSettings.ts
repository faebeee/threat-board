import { useCallback } from "react";
import { api, type Settings } from "@/shared/api";
import { useAction } from "@/shared/ui";

/** Saves a change to some settings and keeps the rest as they are. */
export function useUpdateSettings(settings: Settings): (change: Partial<Settings>) => void {
  const run = useAction();
  return useCallback((change: Partial<Settings>) => run(api.setSettings({ ...settings, ...change })), [run, settings]);
}
