import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Confirm } from "./Confirm";

function setup() {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(<Confirm title="Remove shop?" body="The folder is not deleted." action="Remove" onConfirm={onConfirm} onClose={onClose} />);
  return { onConfirm, onClose, user: userEvent.setup() };
}

describe("Confirm", () => {
  it("is named by its question and explains the consequence", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Remove shop?" })).toHaveTextContent("The folder is not deleted.");
  });

  it("focuses Cancel, so Enter is safe", () => {
    setup();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("confirms only with the action button", async () => {
    const { onConfirm, onClose, user } = setup();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("only closes on Cancel", async () => {
    const { onConfirm, onClose, user } = setup();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
