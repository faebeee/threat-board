import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type Snapshot } from "@/shared/api";
import { makeFolder, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { windowMock } from "@/test/tauri";
import { TopBar, type TopBarProps } from "./TopBar";

function setup(snapshot: Snapshot = makeSnapshot(), props: Partial<TopBarProps> = {}) {
  const handlers = { onPick: vi.fn(), onAdd: vi.fn(), onSettings: vi.fn() };
  const view = renderWithBoard(<TopBar title="Overview" folder={null} progress="" {...handlers} {...props} />, { snapshot });
  return { ...view, ...handlers };
}

describe("TopBar", () => {
  it("shows the screen name, project menu, scan and LIVE mark", () => {
    setup();
    const bar = screen.getByRole("banner");
    expect(screen.getByRole("heading", { level: 1, name: "Overview" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /All projects/ })).toBeInTheDocument();
    expect(bar).toHaveTextContent("Scanned 5 minutes ago");
    expect(screen.getByText("LIVE")).toBeInTheDocument();
  });

  it("has no project menu on a screen that always shows every project", () => {
    setup(undefined, { onPick: undefined });
    expect(screen.queryByRole("button", { name: /All projects/ })).toBeNull();
    expect(screen.getByRole("banner")).toHaveTextContent("Scanned 5 minutes ago");
  });

  it("has no project menu before the first project", () => {
    setup(makeSnapshot({ folders: [] }));
    expect(screen.queryByRole("button", { name: /All projects/ })).toBeNull();
  });

  it("switches between dark and light mode", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Switch to light mode" }));
    expect(document.documentElement.dataset.mode).toBe("light");
    await user.click(screen.getByRole("button", { name: "Switch to dark mode" }));
    expect(document.documentElement.dataset.mode).toBe("dark");
    expect(localStorage.getItem("mode")).toBe("dark");
  });

  it("checks now, but not while a check runs", async () => {
    const refresh = vi.spyOn(api, "refresh").mockResolvedValue();
    const { user, unmount } = setup();
    await user.click(screen.getByRole("button", { name: "Check now" }));
    expect(refresh).toHaveBeenCalled();
    unmount();
    setup(undefined, { progress: "Checking shop" });
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    expect(screen.getByText("CHECKING")).toBeInTheDocument();
  });

  it("opens the project settings from the project menu", async () => {
    const { user, onSettings } = setup(makeSnapshot({ folders: [makeFolder()] }));
    await user.click(screen.getByRole("button", { name: /All projects/ }));
    await user.click(screen.getByRole("menuitem", { name: "Project settings…" }));
    expect(onSettings).toHaveBeenCalled();
  });

  it("drags the window by its bare title bar only", async () => {
    const { user } = setup();
    await user.pointer({ keys: "[MouseLeft]", target: screen.getByRole("banner") });
    expect(windowMock.startDragging).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Check now" }));
    expect(windowMock.startDragging).toHaveBeenCalledTimes(1);
    await user.dblClick(screen.getByRole("banner"));
    expect(windowMock.toggleMaximize).toHaveBeenCalled();
  });
});
