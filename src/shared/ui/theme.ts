import { useSyncExternalStore } from "react";

/** The colour themes the app offers (DESIGN_SPEC.md §16.2), each in a dark and a light mode. The first is the default. */
export const THEMES = [
  { id: "teal", name: "Teal", description: "Glass ops, the original" },
  { id: "violet", name: "Violet", description: "Deep indigo with a lilac accent" },
  { id: "lime", name: "Lime", description: "Night green with a lime accent" },
  { id: "magenta", name: "Magenta", description: "Plum with a pink accent" },
  { id: "graphite", name: "Graphite", description: "Neutral grey, no colour" },
] as const;

/** One of the `THEMES`. */
export type ThemeId = (typeof THEMES)[number]["id"];

/** Dark or light, or whatever the system uses. Dark is the default. */
export const MODES = ["dark", "light", "system"] as const;
/** One of the `MODES`. */
export type Mode = (typeof MODES)[number];

const THEME_KEY = "theme";
const MODE_KEY = "mode";
const QUERY = "(prefers-color-scheme: light)";
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
const systemLight = () => typeof window.matchMedia === "function" && window.matchMedia(QUERY).matches;

/** The theme remembered between restarts; the default when none is stored or it is no longer offered. */
export function storedTheme(): ThemeId {
  const stored = localStorage.getItem(THEME_KEY);
  return THEMES.find((t) => t.id === stored)?.id ?? THEMES[0].id;
}

/** The mode remembered between restarts; dark when none is stored. */
export function storedMode(): Mode {
  const stored = localStorage.getItem(MODE_KEY);
  return MODES.find((m) => m === stored) ?? MODES[0];
}

/** Whether the window is drawn dark or light now: the stored mode, with "system" worked out from the system's choice. */
export function shownMode(): "dark" | "light" {
  const mode = storedMode();
  if (mode !== "system") return mode;
  return systemLight() ? "light" : "dark";
}

function show() {
  document.documentElement.dataset.theme = storedTheme();
  document.documentElement.dataset.mode = shownMode();
  notify();
}

/** Shows the window in `theme` and remembers it. Canvases and other readers of the colours redraw through `useTheme`. */
export function applyTheme(theme: ThemeId): void {
  localStorage.setItem(THEME_KEY, theme);
  show();
}

/** Shows the window in `mode` and remembers it. */
export function applyMode(mode: Mode): void {
  localStorage.setItem(MODE_KEY, mode);
  show();
}

/**
 * Shows the stored theme and mode, and follows the system's dark or light choice from then on while the mode is
 * "system". Call once before the first paint; returns a function that stops following.
 */
export function startAppearance(): () => void {
  show();
  if (typeof window.matchMedia !== "function") return () => undefined;
  const media = window.matchMedia(QUERY);
  const onChange = () => {
    if (storedMode() === "system") show();
  };
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** The theme in use; the component renders again when it changes. */
export function useTheme(): ThemeId {
  return useSyncExternalStore(subscribe, storedTheme, () => THEMES[0].id);
}

/** The mode chosen, "system" included; the component renders again when it changes. */
export function useMode(): Mode {
  return useSyncExternalStore(subscribe, storedMode, () => MODES[0]);
}

/** Whether the window is drawn dark or light; changes with the mode, and with the system while the mode is "system". */
export function useShownMode(): "dark" | "light" {
  return useSyncExternalStore(subscribe, shownMode, () => "dark");
}
