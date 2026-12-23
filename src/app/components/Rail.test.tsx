import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { APP_VERSION } from "@/shared/lib/version";
import { Rail } from "./Rail";

describe("Rail", () => {
  it("marks the current screen and switches to the other", async () => {
    const onView = vi.fn();
    render(<Rail view="overview" onView={onView} showViews />);
    expect(screen.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Board" })).not.toHaveAttribute("aria-current");
    await userEvent.click(screen.getByRole("button", { name: "Board" }));
    expect(onView).toHaveBeenCalledWith("board");
    await userEvent.click(screen.getByRole("button", { name: "Exposure history" }));
    expect(onView).toHaveBeenCalledWith("history");
    await userEvent.click(screen.getByRole("button", { name: "Briefings" }));
    expect(onView).toHaveBeenCalledWith("briefings");
  });

  it.each(["project", "project-settings"] as const)("marks the overview while a screen of one project is in view: %s", (view) => {
    render(<Rail view={view} onView={vi.fn()} showViews />);
    expect(screen.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  });

  it("opens settings, and marks it while it is in view", async () => {
    const onView = vi.fn();
    const { rerender } = render(<Rail view="board" onView={onView} showViews />);
    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(onView).toHaveBeenCalledWith("settings");
    rerender(<Rail view="settings" onView={onView} showViews />);
    expect(screen.getByRole("button", { name: "Settings" })).toHaveAttribute("aria-current", "page");
  });

  it("hides the screens before the first project", () => {
    render(<Rail view="overview" onView={vi.fn()} showViews={false} />);
    expect(screen.queryByRole("button", { name: "Overview" })).toBeNull();
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Screens" })).toHaveTextContent("Threat Board");
  });

  it("shows the version of the app under Settings", () => {
    render(<Rail view="overview" onView={vi.fn()} showViews={false} />);
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
    expect(screen.getByText(`Version ${APP_VERSION}`)).toBeInTheDocument();
    expect(screen.getByText(`v${APP_VERSION}`)).toHaveAttribute("aria-hidden", "true");
  });
});
