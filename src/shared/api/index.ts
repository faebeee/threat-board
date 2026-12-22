/**
 * The boundary to the Rust backend: the only code that imports `@tauri-apps/*`.
 * Everything else imports from here, so tests can mock one place.
 */
export { api, type Api } from "./client";
export { EVENTS, onChanged, onFixRun, onProgress, unsubscribe } from "./events";
export { SnapshotProvider } from "./SnapshotProvider";
export { useSnapshot } from "./snapshotContext";
export { chooseSaveFile, dragWindow, onFolderDrop, openExternal, pickFolders } from "./system";
export * from "./types";
export { DEMO_REFUSAL, isDemo, setDemo, useDemo } from "./demo";
export { useLiveSnapshot, type LiveSnapshot } from "./useLiveSnapshot";
