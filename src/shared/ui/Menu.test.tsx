import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Menu } from "./Menu";

function Example({ onAdd = () => {} }: { onAdd?: () => void }) {
  return (
    <>
      <Menu className="project-switch">
        <Menu.Trigger title="Projects">All projects</Menu.Trigger>
        <Menu.List>
          <Menu.Item current onSelect={() => {}}>
            shop
          </Menu.Item>
          <Menu.Separator />
          <Menu.Item onSelect={onAdd}>Add project…</Menu.Item>
        </Menu.List>
      </Menu>
      <p>Outside</p>
    </>
  );
}

describe("Menu", () => {
  it("opens and closes from its button", async () => {
    const user = userEvent.setup();
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "All projects" });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger).toHaveAttribute("title", "Projects");
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(trigger).toHaveAttribute("aria-controls", screen.getByRole("menu").id);
    expect(screen.getByRole("menuitem", { name: "shop" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("separator")).toBeInTheDocument();
    await user.click(trigger);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes after an item ran its action", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(<Example onAdd={onAdd} />);
    await user.click(screen.getByRole("button", { name: "All projects" }));
    await user.click(screen.getByRole("menuitem", { name: "Add project…" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on a press outside", async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole("button", { name: "All projects" }));
    await user.click(screen.getByText("Outside"));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("works from the keyboard: opens on the first item, arrows move, Esc returns to the button", async () => {
    const user = userEvent.setup();
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "All projects" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("menuitem", { name: "shop" })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Add project…" })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "shop" })).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("menuitem", { name: "Add project…" })).toHaveFocus();
    await user.keyboard("{Home}{ArrowUp}");
    expect(screen.getByRole("menuitem", { name: "Add project…" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("leaves the focus alone when opened with the mouse", async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole("button", { name: "All projects" }));
    expect(screen.getByRole("button", { name: "All projects" })).toHaveFocus();
  });

  it("refuses parts outside a menu", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Menu.List>x</Menu.List>)).toThrow("<Menu.List> must be inside <Menu>");
  });
});
