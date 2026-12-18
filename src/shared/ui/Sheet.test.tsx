import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Sheet } from "./Sheet";

function Example({ onClose = () => {} }: { onClose?: () => void }) {
  return (
    <Sheet onClose={onClose} overlay={<p>Overlay</p>}>
      <Sheet.Header>
        <span>High</span>
      </Sheet.Header>
      <Sheet.Body>
        <Sheet.Title className="code-title">lodash</Sheet.Title>
        <Sheet.Section title="Fix">
          <p>Update to 4.17.21</p>
        </Sheet.Section>
      </Sheet.Body>
      <Sheet.Footer>
        <Sheet.Actions>
          <button className="btn">Done</button>
        </Sheet.Actions>
      </Sheet.Footer>
    </Sheet>
  );
}

describe("Sheet", () => {
  it("is a dialog on the right, named by its title", () => {
    render(<Example />);
    const sheet = screen.getByRole("dialog", { name: "lodash" });
    expect(sheet).toHaveClass("sheet-right");
    expect(screen.getByRole("heading", { level: 1, name: "lodash" })).toHaveClass("code-title");
  });

  it("names each section by its heading", () => {
    render(<Example />);
    expect(screen.getByRole("region", { name: "Fix" })).toHaveTextContent("Update to 4.17.21");
  });

  it("keeps the overlay outside the scrolling content", () => {
    render(<Example />);
    expect(screen.getByText("Overlay").closest(".sheet")).toBeNull();
    expect(screen.getByText("High").closest(".sheet-head")).not.toBeNull();
  });

  it("closes with the × or a footer action", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { unmount } = render(<Example onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    render(<Example onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
