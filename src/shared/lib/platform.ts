/** True on macOS, where shortcuts use ⌘ and the title bar leaves room for the traffic lights. */
export const isMac = typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");

/** "Show in Finder" on macOS. */
export const REVEAL_LABEL = isMac ? "Show in Finder" : "Show in the file manager";
