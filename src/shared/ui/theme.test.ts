import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyMode, applyTheme, shownMode, startAppearance, storedMode, storedTheme, THEMES, useMode, useShownMode, useTheme } from "./theme";

/** A system that prefers `light`, whose choice can be changed with the returned function. */
function systemPrefers(light: boolean) {
  const listeners = new Set<() => void>();
  const media = {
    matches: light,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );
  return (next: boolean) => {
    media.matches = next;
    for (const l of listeners) l();
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("storedTheme", () => {
  it("is the default with nothing stored, or with a theme no longer offered", () => {
    expect(storedTheme()).toBe(THEMES[0].id);
    localStorage.setItem("theme", "sepia");
    expect(storedTheme()).toBe("teal");
  });

  it("is the remembered theme", () => {
    localStorage.setItem("theme", "violet");
    expect(storedTheme()).toBe("violet");
  });
});

describe("storedMode and shownMode", () => {
  it("are dark with nothing stored, or with a mode no longer offered", () => {
    expect(storedMode()).toBe("dark");
    localStorage.setItem("mode", "sepia");
    expect(storedMode()).toBe("dark");
    expect(shownMode()).toBe("dark");
  });

  it("work out the system mode from the system's choice", () => {
    localStorage.setItem("mode", "system");
    systemPrefers(true);
    expect(storedMode()).toBe("system");
    expect(shownMode()).toBe("light");
  });
});

describe("applyTheme and applyMode", () => {
  it("mark the document and remember the choice", () => {
    applyTheme("lime");
    applyMode("light");
    expect(document.documentElement.dataset.theme).toBe("lime");
    expect(document.documentElement.dataset.mode).toBe("light");
    expect(storedTheme()).toBe("lime");
    expect(storedMode()).toBe("light");
  });
});

describe("startAppearance", () => {
  it("shows the stored choice and follows the system while the mode is system", () => {
    localStorage.setItem("theme", "magenta");
    localStorage.setItem("mode", "system");
    const change = systemPrefers(false);
    const stop = startAppearance();
    expect(document.documentElement.dataset.theme).toBe("magenta");
    expect(document.documentElement.dataset.mode).toBe("dark");
    change(true);
    expect(document.documentElement.dataset.mode).toBe("light");
    applyMode("dark");
    change(false);
    change(true);
    expect(document.documentElement.dataset.mode).toBe("dark");
    stop();
  });
});

describe("useTheme, useMode and useShownMode", () => {
  it("follow what is applied", () => {
    const { result } = renderHook(() => ({ theme: useTheme(), mode: useMode(), shown: useShownMode() }));
    expect(result.current).toEqual({ theme: "teal", mode: "dark", shown: "dark" });
    act(() => {
      applyTheme("magenta");
      applyMode("light");
    });
    expect(result.current).toEqual({ theme: "magenta", mode: "light", shown: "light" });
  });
});
