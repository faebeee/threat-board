import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DismissSelect } from "./DismissSelect";

const REASONS = [
  { label: "Accepted risk", reviewDays: 90 },
  { label: "Wrong match", reviewDays: 0 },
  { label: "Odd", reviewDays: 45 },
];

describe("DismissSelect", () => {
  it("asks for a reason, then a review date, and names what it dismisses", async () => {
    const onDismiss = vi.fn();
    const user = userEvent.setup();
    render(<DismissSelect label="Dismiss" subject="CVE-1" reasons={REASONS} onDismiss={onDismiss} />);
    const select = screen.getByRole("combobox", { name: "Dismiss CVE-1" });
    expect(select).toHaveValue("");
    await user.selectOptions(select, "Accepted risk");
    expect(onDismiss).not.toHaveBeenCalled();
    const group = screen.getByRole("group", { name: "Dismiss CVE-1" });
    expect(group).toHaveTextContent("Accepted risk.");
    const review = screen.getByRole("combobox", { name: "Look again" });
    expect(review).toHaveValue("90");
    await user.selectOptions(review, "In a year");
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledWith("Accepted risk", 365);
  });

  it("starts over when cancelled, and keeps unusual review periods", async () => {
    const user = userEvent.setup();
    render(<DismissSelect label="Dismiss all" reasons={REASONS} onDismiss={() => {}} />);
    expect(screen.getByRole("option", { name: "Dismiss all…" })).toBeDisabled();
    await user.selectOptions(screen.getByRole("combobox", { name: "Dismiss all" }), "Odd");
    expect(screen.getByRole("combobox", { name: "Look again" })).toHaveDisplayValue("In 45 days");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("combobox", { name: "Dismiss all" })).toBeInTheDocument();
  });
});
