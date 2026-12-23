import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Snapshot } from "@/shared/api";
import { makeFolder, makePackage, makeSnapshot, makeSource, NOW } from "@/test/fixtures";
import { dragDropHandlers, emit, invokeMock, listenerCount, openDialog, windowMock } from "@/test/tauri";
import { App } from "./App";

const shop = makeFolder();
const panel = makeFolder({ id: "/work/panel", name: "panel", path: "/Users/me/work/panel" });

/** Answers `snapshot` with the given board and records every other command. */
function backend(snapshot: Snapshot, answers: Record<string, unknown> = {}) {
  let current = snapshot;
  invokeMock.mockImplementation((command: string) => {
    if (command === "snapshot") return Promise.resolve(current);
    if (command === "threat_history" && !(command in answers)) return Promise.resolve([]);
    if (command === "agent_prompt" && !(command in answers)) return Promise.resolve({ text: "", packages: 0, risks: 0 });
    if (command in answers) {
      const answer = answers[command];
      // Tauri rejects with the backend's message as a plain string.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return answer instanceof Error ? Promise.reject(answer.message) : Promise.resolve(answer);
    }
    return Promise.resolve(undefined);
  });
  return { update: (next: Snapshot) => (current = next) };
}

const called = (command: string) => invokeMock.mock.calls.filter(([c]) => c === command).map(([, args]) => args);

async function start(snapshot = makeSnapshot({ folders: [shop, panel] }), answers?: Record<string, unknown>) {
  vi.useFakeTimers({ now: NOW * 1000, toFake: ["Date"] });
  const server = backend(snapshot, answers);
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("banner");
  return { user, ...server };
}

describe("App", () => {
  it("shows a loading line until the board arrives", () => {
    invokeMock.mockReturnValue(new Promise(() => {}));
    render(<App />);
    expect(screen.getByText("Opening the board…")).toBeInTheDocument();
  });

  it("welcomes a first-time user and adds the chosen folder", async () => {
    openDialog.mockResolvedValue(["/Users/me/work/shop"]);
    const { user } = await start(makeSnapshot({ folders: [] }), { add_folder: "/work/shop" });
    await user.click(screen.getByRole("button", { name: "Choose folder…" }));
    expect(called("add_folder")).toEqual([{ path: "/Users/me/work/shop" }]);
  });

  it("reloads when the backend reports a change", async () => {
    const { update } = await start();
    update(makeSnapshot({ folders: [shop, panel], errors: ["OSV could not connect"] }));
    act(() => emit("changed"));
    expect(await screen.findByRole("alert")).toHaveTextContent("1 problem in the last checkOSV could not connect");
    expect(screen.getByText("DEGRADED")).toBeInTheDocument();
  });

  it("shows progress while the backend checks", async () => {
    await start();
    act(() => emit("progress", { message: "Checking shop" }));
    expect(screen.getByRole("status", { name: "Checking shop" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    act(() => emit("progress", { message: "" }));
    expect(screen.getByRole("button", { name: "Check now" })).toBeEnabled();
  });

  it("has no project menu on the overview, which shows every project, and switches projects on the other screens", async () => {
    const snapshot = makeSnapshot({ folders: [shop, panel], packages: [makePackage({ tier: "act" })] });
    const { user } = await start(snapshot);
    expect(screen.queryByRole("button", { name: /All projects/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Board" }));
    await user.click(screen.getByRole("button", { name: /All projects/ }));
    expect(screen.getByRole("menuitem", { name: /shop/ })).toHaveTextContent("shop1");
    await user.click(screen.getByRole("menuitem", { name: "panel" }));
    expect(screen.getByRole("button", { name: /~\/work\/panel/ })).toHaveTextContent("panel");
    await user.keyboard("{Escape}");
  });

  it("opens on the overview and switches screens from the rail or with ⌘1 to ⌘5", async () => {
    const mod = navigator.userAgent.includes("Mac") ? "Meta" : "Control";
    const { user } = await start(makeSnapshot({ folders: [shop], packages: [makePackage({ tier: "act" })] }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Situation");
    expect(screen.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    await user.click(screen.getByRole("button", { name: "Board" }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Board");
    await user.keyboard(`{${mod}>}1{/${mod}}`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Situation");
    await user.keyboard(`{${mod}>}2{/${mod}}`);
    expect(screen.getByRole("button", { name: "Board" })).toHaveAttribute("aria-current", "page");
    await user.keyboard(`{${mod}>}3{/${mod}}`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Exposure history");
    expect(screen.getByRole("button", { name: "Search history" })).toBeInTheDocument();
    await user.keyboard(`{${mod}>}4{/${mod}}`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Briefings");
    expect(screen.getByRole("searchbox", { name: "Search briefings" })).toBeInTheDocument();
    await user.keyboard(`{${mod}>}5{/${mod}}`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Situation room");
    expect(screen.getByRole("button", { name: "Situation room" })).toHaveAttribute("aria-current", "page");
  });

  it("shows every project in the situation room, without a project menu", async () => {
    const { user } = await start(makeSnapshot({ folders: [shop, panel], packages: [makePackage({ tier: "act" })] }));
    await user.click(screen.getByRole("button", { name: "Situation room" }));
    expect(screen.getByRole("region", { name: "Exposure" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Live intel" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /All projects/ })).toBeNull();
  });

  it("opens a project's detail from the overview, and goes back", async () => {
    const { user } = await start(makeSnapshot({ folders: [shop], packages: [makePackage({ tier: "act" })] }));
    await user.click(screen.getByRole("button", { name: `Open ${shop.name}` }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Project");
    expect(screen.getByRole("heading", { level: 2, name: shop.name })).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Screens" })).getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    await user.click(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("button", { name: "Overview" }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Situation");
  });

  it("closes the project menu with Esc or a click outside", async () => {
    const { user } = await start();
    await user.click(screen.getByRole("button", { name: "Board" }));
    await user.click(screen.getByRole("button", { name: /All projects/ }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    await user.click(screen.getByRole("button", { name: /All projects/ }));
    await user.click(screen.getByText("Threat Board"));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("checks now with the button or ⌘R / Ctrl+R, and opens settings with ⌘, / Ctrl+,", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { user } = await start();
    await user.click(screen.getByRole("button", { name: "Check now" }));
    const mod = navigator.userAgent.includes("Mac") ? "Meta" : "Control";
    await user.keyboard(`{${mod}>}r{/${mod}}`);
    expect(called("refresh")).toHaveLength(2);
    await user.keyboard(`{${mod}>},{/${mod}}`);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers to add a GitHub repository before the first project", async () => {
    const { user } = await start(makeSnapshot({ folders: [] }));
    await user.click(screen.getByRole("button", { name: "Monitor a GitHub repository…" }));
    expect(screen.getByRole("textbox", { name: "GitHub repository" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Connect GitHub" }));
    expect(screen.getByRole("button", { name: "Settings" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("region", { name: "GitHub" })).toBeInTheDocument();
  });

  it("sets up a project from the project menu, and goes back to the overview once it is removed", async () => {
    const { user } = await start(undefined, { remove_folder: undefined });
    await user.click(screen.getByRole("button", { name: "Board" }));
    await user.click(screen.getByRole("button", { name: /All projects/ }));
    await user.click(screen.getByRole("menuitem", { name: "Project settings…" }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Project settings");
    await user.click(within(screen.getByRole("group", { name: "Projects" })).getByRole("button", { name: "panel" }));
    await user.click(screen.getByRole("button", { name: "Services" }));
    await user.click(screen.getByRole("button", { name: "Manage all services" }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Settings");
    await user.click(screen.getByRole("button", { name: "Board" }));
    await user.click(screen.getByRole("button", { name: /panel/ }));
    await user.click(screen.getByRole("menuitem", { name: "Project settings…" }));
    await user.click(screen.getByRole("button", { name: "Remove panel…" }));
    await user.click(screen.getByRole("button", { name: "Stop monitoring" }));
    expect(called("remove_folder")).toEqual([{ id: panel.id }]);
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Situation"));
  });

  it("opens the source settings from the status bar", async () => {
    const { user } = await start(makeSnapshot({ folders: [shop], sources: [makeSource({ error: "HTTP 500" })] }));
    await user.click(screen.getByRole("button", { name: /News & Mastodon 1 of 1 failing/ }));
    expect(screen.getByRole("heading", { name: "Sources" })).toBeInTheDocument();
  });

  it("adds folders dropped on the window, and says when one fails", async () => {
    const { user } = await start(undefined, { add_folder: new Error("Not a folder") });
    const drop = (payload: { type: string; paths?: string[] }) => dragDropHandlers.forEach((h) => h({ payload }));
    // The window subscribes to drops in an effect; wait for it, so the drag is not sent to nobody.
    await waitFor(() => expect(dragDropHandlers.size).toBe(1));
    act(() => drop({ type: "enter" }));
    expect(document.querySelector(".app")).toHaveAttribute("data-dragging", "true");
    // Let the rejected add_folder settle inside act, so the error is rendered before the assertions.
    await act(async () => {
      drop({ type: "drop", paths: ["/tmp/file.txt"] });
      await vi.waitFor(() => expect(called("add_folder")).toHaveLength(1));
    });
    expect(document.querySelector(".app")).not.toHaveAttribute("data-dragging");
    expect(await screen.findByRole("alert", {}, { timeout: 3000 })).toHaveTextContent("The folder was not addedNot a folder");
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("drags the window by the bare title bar only", async () => {
    const { user } = await start();
    await user.pointer({ keys: "[MouseLeft]", target: screen.getByRole("banner") });
    expect(windowMock.startDragging).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Check now" }));
    expect(windowMock.startDragging).toHaveBeenCalledTimes(1);
    await user.dblClick(screen.getByRole("banner"));
    expect(windowMock.toggleMaximize).toHaveBeenCalled();
  });

  it("stops listening to the backend when it closes", async () => {
    await start();
    const { unmount } = render(<App />);
    await waitFor(() => expect(listenerCount("changed")).toBe(2));
    unmount();
    await waitFor(() => expect(listenerCount("changed")).toBe(1));
  });
});
