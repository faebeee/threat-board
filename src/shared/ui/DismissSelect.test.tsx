import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DismissSelect } from "./DismissSelect";

describe("DismissSelect", () => {
  it("asks for a reason and names what it dismisses", async () => {
    const onDismiss = vi.fn();
    render(<DismissSelect label="Dismiss" subject="CVE-1" reasons={["Accepted risk", "Wrong match"]} onDismiss={onDismiss} />);
    const select = screen.getByRole("combobox", { name: "Dismiss CVE-1" });
    expect(select).toHaveValue("");
    await userEvent.setup().selectOptions(select, "Wrong match");
    expect(onDismiss).toHaveBeenCalledWith("Wrong match");
  });

  it("is named by its label alone without a subject", () => {
    render(<DismissSelect label="Dismiss all" reasons={["Accepted risk"]} onDismiss={() => {}} />);
    expect(screen.getByRole("combobox", { name: "Dismiss all" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Dismiss all…" })).toBeDisabled();
  });
});
