import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Rail } from "./Rail";

describe("Rail", () => {
  it("marks the current screen and switches to the other", async () => {
    const onView = vi.fn();
    render(<Rail view="overview" onView={onView} onSettings={vi.fn()} showViews />);
    expect(screen.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Board" })).not.toHaveAttribute("aria-current");
    await userEvent.click(screen.getByRole("button", { name: "Board" }));
    expect(onView).toHaveBeenCalledWith("board");
    await userEvent.click(screen.getByRole("button", { name: "Exposure history" }));
    expect(onView).toHaveBeenCalledWith("history");
  });

  it("opens settings", async () => {
    const onSettings = vi.fn();
    render(<Rail view="board" onView={vi.fn()} onSettings={onSettings} showViews />);
    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(onSettings).toHaveBeenCalled();
  });

  it("hides the screens before the first project", () => {
    render(<Rail view="overview" onView={vi.fn()} onSettings={vi.fn()} showViews={false} />);
    expect(screen.queryByRole("button", { name: "Overview" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Screens" })).toHaveTextContent("Situation Board");
  });
});
