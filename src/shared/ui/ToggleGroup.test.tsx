import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ToggleGroup } from "./ToggleGroup";

describe("ToggleGroup", () => {
  it("is a named group of pressed buttons", async () => {
    const onChange = vi.fn();
    render(
      <ToggleGroup label="Show" value="relevant" onChange={onChange}>
        <ToggleGroup.Item value="relevant">Relevant</ToggleGroup.Item>
        <ToggleGroup.Item value="all">All</ToggleGroup.Item>
      </ToggleGroup>,
    );
    expect(screen.getByRole("group", { name: "Show" })).toHaveClass("segmented");
    expect(screen.getByRole("button", { name: "Relevant" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "false");
    await userEvent.setup().click(screen.getByRole("button", { name: "All" }));
    expect(onChange).toHaveBeenCalledWith("all");
  });

  it("refuses an item outside a group", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<ToggleGroup.Item value="a">A</ToggleGroup.Item>)).toThrow("<ToggleGroup.Item> must be inside <ToggleGroup>");
  });
});
