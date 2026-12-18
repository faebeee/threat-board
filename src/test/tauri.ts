/**
 * Stand-ins for the Tauri modules, installed for every test by setup.ts.
 * Tests drive the backend through `invokeMock` and `emit`, or spy on `api` directly.
 */
import { vi } from "vitest";

type Handler = (event: { payload: unknown }) => void;
const listeners = new Map<string, Set<Handler>>();

export const invokeMock = vi.fn<(command: string, args?: unknown) => Promise<unknown>>(() => Promise.resolve(undefined));

export function listen(event: string, handler: Handler) {
  const set = listeners.get(event) ?? new Set<Handler>();
  set.add(handler);
  listeners.set(event, set);
  return Promise.resolve(() => void set.delete(handler));
}

/** Sends an event as the backend would. */
export function emit(event: string, payload?: unknown) {
  for (const handler of listeners.get(event) ?? []) handler({ payload });
}

/** How many handlers listen to an event, to check that components unsubscribe. */
export const listenerCount = (event: string) => listeners.get(event)?.size ?? 0;

export const dragDropHandlers = new Set<(e: { payload: { type: string; paths?: string[] } }) => void>();
export const windowMock = { startDragging: vi.fn(() => Promise.resolve()), toggleMaximize: vi.fn(() => Promise.resolve()) };
export const openDialog = vi.fn<() => Promise<string[] | null>>(() => Promise.resolve(null));
export const saveDialog = vi.fn<(options?: unknown) => Promise<string | null>>(() => Promise.resolve(null));
export const openUrl = vi.fn(() => Promise.resolve());

export function resetTauri() {
  listeners.clear();
  dragDropHandlers.clear();
  invokeMock.mockReset();
  invokeMock.mockImplementation(() => Promise.resolve(undefined));
  openDialog.mockReset();
  openDialog.mockImplementation(() => Promise.resolve(null));
  saveDialog.mockReset();
  saveDialog.mockImplementation(() => Promise.resolve(null));
  openUrl.mockClear();
  windowMock.startDragging.mockClear();
  windowMock.toggleMaximize.mockClear();
}
