import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";

/** Window, dialog and browser access, kept apart from the data API so components stay easy to test. */

/** Opens a link in the default browser instead of inside the app. */
export const openExternal = (url: string) => openUrl(url);

/** Asks for one or more folders; resolves with an empty list when cancelled. */
export async function pickFolders(): Promise<string[]> {
  const picked = await open({ directory: true, multiple: true, title: "Choose project folders to monitor" });
  return picked ?? [];
}

/** Asks where to save a JSON file; resolves with null when cancelled. */
export async function chooseSaveFile(defaultName: string): Promise<string | null> {
  return (await save({ defaultPath: defaultName, filters: [{ name: "JSON", extensions: ["json"] }] })) ?? null;
}

export type DropState = "hover" | "none";

/** Reports folders dropped on the window, and whether something is being dragged over it. */
export function onFolderDrop(onState: (state: DropState) => void, onDrop: (paths: string[]) => void) {
  return getCurrentWebview().onDragDropEvent((e) => {
    const { type } = e.payload;
    onState(type === "enter" || type === "over" ? "hover" : "none");
    if (e.payload.type === "drop") onDrop(e.payload.paths);
  });
}

/** Moves the window, or maximizes it on a double click, like a native title bar. */
export function dragWindow(doubleClick: boolean) {
  const win = getCurrentWindow();
  return doubleClick ? win.toggleMaximize() : win.startDragging();
}
