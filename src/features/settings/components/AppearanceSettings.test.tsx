import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithBoard } from "@/test/render";
import { AppearanceSettings } from "./AppearanceSettings";

describe("AppearanceSettings", () => {
  it("offers every theme with the one in use chosen", () => {
    renderWithBoard(<AppearanceSettings />);
    const group = screen.getByRole("group", { name: "Theme" });
    expect(group).toBeInTheDocument();
    expect(screen.getAllByRole("radio").map((r) => r.closest("label")?.querySelector(".theme-name")?.textContent)).toEqual([
      "Teal",
      "Violet",
      "Lime",
      "Magenta",
      "Graphite",
    ]);
    expect(screen.getByRole("radio", { name: /^Teal/ })).toBeChecked();
  });

  it("switches the window to the chosen theme and remembers it", async () => {
    const { user } = renderWithBoard(<AppearanceSettings />);
    await user.click(screen.getByRole("radio", { name: /^Violet/ }));
    expect(screen.getByRole("radio", { name: /^Violet/ })).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe("violet");
    expect(localStorage.getItem("theme")).toBe("violet");
  });

  it("switches between dark, light and the system's mode", async () => {
    const { user } = renderWithBoard(<AppearanceSettings />);
    expect(screen.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Light" }));
    expect(screen.getByRole("button", { name: "Light" })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.mode).toBe("light");
    await user.click(screen.getByRole("button", { name: "Match the system" }));
    expect(localStorage.getItem("mode")).toBe("system");
  });
});
