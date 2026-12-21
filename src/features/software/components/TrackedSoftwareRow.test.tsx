import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeSoftware } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { TrackedSoftwareRow } from "./TrackedSoftwareRow";

const row = (product = makeSoftware(), onRemove = vi.fn()) =>
  renderWithBoard(
    <ul>
      <TrackedSoftwareRow product={product} onRemove={onRemove} />
    </ul>,
  );

describe("TrackedSoftwareRow", () => {
  it("shows what is watched, what was found and how it stands", () => {
    row(makeSoftware({ vulnerabilities: 1, projects: ["/work/shop"] }));
    expect(screen.getByText("Watching news, vendor feed and NVD · found 8.10.30 · used in 1 project")).toBeInTheDocument();
    expect(screen.getByText("1 known vulnerability in 8.10.30")).toHaveClass("error-text");
    expect(screen.getByRole("textbox", { name: "Version of 1Password" })).toHaveAttribute("placeholder", "8.10.30");
  });

  it("saves a new version on Enter and a new place right away", async () => {
    const update = vi.spyOn(api, "updateSoftware").mockResolvedValue();
    const { user } = row();
    await user.type(screen.getByRole("textbox", { name: "Version of 1Password" }), "8.11.0{Enter}");
    expect(update).toHaveBeenCalledWith("1password", "8.11.0", "computer");
    await user.selectOptions(screen.getByRole("combobox", { name: "Where 1Password is used" }), "Infrastructure");
    expect(update).toHaveBeenLastCalledWith("1password", "8.11.0", "infrastructure");
  });

  it("saves nothing when nothing changed, and asks to stop tracking", async () => {
    const update = vi.spyOn(api, "updateSoftware").mockResolvedValue();
    const remove = vi.fn();
    const { user } = row(makeSoftware(), remove);
    await user.click(screen.getByRole("textbox", { name: "Version of 1Password" }));
    await user.tab();
    expect(update).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Stop tracking 1Password" }));
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ id: "1password" }));
  });
});
