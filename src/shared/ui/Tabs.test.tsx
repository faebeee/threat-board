import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Tabs } from "./Tabs";

function Example({ onChange = () => {} }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState<"a" | "b" | "c">("a");
  return (
    <Tabs
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    >
      <Tabs.List label="Pick">
        <Tabs.Tab value="a">Alpha</Tabs.Tab>
        <Tabs.Tab value="b" title="Second">
          Beta
        </Tabs.Tab>
        <Tabs.Tab value="c">Gamma</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel className="body">Showing {value}</Tabs.Panel>
    </Tabs>
  );
}

describe("Tabs", () => {
  it("has one selected tab and one tab stop", () => {
    render(<Example />);
    expect(screen.getByRole("tablist", { name: "Pick" })).toHaveClass("segmented", "small");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute("title", "Second");
  });

  it("names the panel by the selected tab and ties the tabs to it", async () => {
    render(<Example />);
    const panel = screen.getByRole("tabpanel", { name: "Alpha" });
    expect(panel).toHaveClass("body");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("aria-controls", panel.id);
    await userEvent.setup().click(screen.getByRole("tab", { name: "Gamma" }));
    expect(screen.getByRole("tabpanel", { name: "Gamma" })).toHaveTextContent("Showing c");
  });

  it("moves with the arrow keys, Home and End, and wraps around", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Example onChange={onChange} />);
    await user.click(screen.getByRole("tab", { name: "Alpha" }));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveFocus();
    await user.keyboard("{ArrowLeft}{Home}");
    expect(onChange.mock.calls.map(([v]) => v as string)).toEqual(["a", "b", "c", "a", "c", "a"]);
  });

  it("ignores other keys", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Example onChange={onChange} />);
    screen.getByRole("tab", { name: "Alpha" }).focus();
    await user.keyboard("{ArrowDown}x");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("refuses parts outside Tabs", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Tabs.Tab value="a">A</Tabs.Tab>)).toThrow("<Tabs.Tab> must be inside <Tabs>");
  });
});
