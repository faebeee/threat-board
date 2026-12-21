import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import * as tauri from "./tauri";

vi.mock("@tauri-apps/api/core", () => ({ invoke: tauri.invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({ listen: tauri.listen }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: (handler: Parameters<(typeof tauri.dragDropHandlers)["add"]>[0]) => {
      tauri.dragDropHandlers.add(handler);
      return Promise.resolve(() => void tauri.dragDropHandlers.delete(handler));
    },
  }),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => tauri.windowMock }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: tauri.openDialog, save: tauri.saveDialog }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: tauri.openUrl }));

/*
 * jsdom has <dialog> without its behaviour. This adds what the app relies on: showModal/close,
 * returnValue, the close event, and closing through a <form method="dialog"> button.
 */
const proto = HTMLDialogElement.prototype;
proto.showModal = function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
  // Like the browser: focus the first focusable element inside.
  this.querySelector<HTMLElement>("button, [href], input, select, textarea, [tabindex]")?.focus();
};
proto.close = function (this: HTMLDialogElement, value?: string) {
  if (!this.open) return;
  if (value !== undefined) this.returnValue = value;
  this.removeAttribute("open");
  this.dispatchEvent(new Event("close"));
};
document.addEventListener("submit", (e) => {
  const form = e.target as HTMLFormElement;
  if (form.method !== "dialog") return;
  e.preventDefault();
  const value = e.submitter instanceof HTMLButtonElement ? e.submitter.value : "";
  form.closest("dialog")?.close(value);
});

// jsdom has no canvas and logs an error when asked for one. Like a browser without canvas, it gives no context;
// tests that draw replace this with a recording context.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;

afterEach(() => {
  cleanup();
  tauri.resetTauri();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.mode;
  vi.useRealTimers();
});
