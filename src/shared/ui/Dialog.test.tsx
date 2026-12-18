import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";

describe("Dialog", () => {
  it("opens as a modal named by its title", () => {
    render(
      <Dialog className="modal" onClose={() => {}}>
        <Dialog.Header>
          <Dialog.Title>Settings</Dialog.Title>
        </Dialog.Header>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveClass("modal");
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
  });

  it("can be named by a label instead", () => {
    render(
      <Dialog className="modal" label="Details" onClose={() => {}}>
        <p>Text</p>
      </Dialog>,
    );
    expect(screen.getByRole("dialog", { name: "Details" })).not.toHaveAttribute("aria-labelledby");
  });

  it("closes with the × in its header", async () => {
    const onClose = vi.fn();
    render(
      <Dialog className="modal" onClose={onClose}>
        <Dialog.Header>
          <Dialog.Title>Settings</Dialog.Title>
        </Dialog.Header>
      </Dialog>,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledWith("");
    expect(screen.getByRole("dialog", { hidden: true })).not.toHaveAttribute("open");
  });

  it("passes the value of the action that closed it", async () => {
    const onClose = vi.fn();
    render(
      <Dialog className="modal" label="Save?" onClose={onClose}>
        <Dialog.Actions>
          <button value="no">No</button>
          <button value="yes">Yes</button>
        </Dialog.Actions>
      </Dialog>,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Yes" }));
    expect(onClose).toHaveBeenCalledWith("yes");
  });

  it("closes on a press on the backdrop, but not on its content", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Dialog className="modal" label="Details" onClose={onClose}>
        <p>Inside</p>
      </Dialog>,
    );
    await user.click(screen.getByText("Inside"));
    expect(onClose).not.toHaveBeenCalled();
    await user.pointer({ keys: "[MouseLeft>]", target: screen.getByRole("dialog") });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("refuses a title outside a dialog", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Dialog.Title>Lost</Dialog.Title>)).toThrow("<Dialog.Title> must be inside a <Dialog> or <Sheet>");
  });
});
