import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ChooseDialog } from "./ChooseDialog";

const choices = [
  { id: "a", label: "Alpha" },
  { id: "b", label: "Beta" },
];

function setup(allowNone = false) {
  const onChoose = vi.fn();
  const onClose = vi.fn();
  render(
    <ChooseDialog
      title="Which ones?"
      body="Pick."
      choices={choices}
      chosen={["b"]}
      action="Save"
      allowNone={allowNone}
      onChoose={onChoose}
      onClose={onClose}
    />,
  );
  return { onChoose, onClose, user: userEvent.setup() };
}

describe("ChooseDialog", () => {
  it("starts with what is chosen and returns the choice in the listed order", async () => {
    const { onChoose, onClose, user } = setup();
    expect(screen.getByRole("checkbox", { name: "Beta" })).toBeChecked();
    await user.click(screen.getByRole("checkbox", { name: "Alpha" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onChoose).toHaveBeenCalledWith(["a", "b"]);
    expect(onClose).toHaveBeenCalled();
  });

  it("needs a choice, unless none is fine", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("checkbox", { name: "Beta" }));
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("accepts none when that is allowed, and changes nothing on Cancel", async () => {
    const { onChoose, user } = setup(true);
    await user.click(screen.getByRole("checkbox", { name: "Beta" }));
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onChoose).not.toHaveBeenCalled();
  });
});
