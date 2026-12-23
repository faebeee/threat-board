import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeFolder } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ProjectChecks } from "./ProjectChecks";

const shop = makeFolder({ checks: { codeScan: null, secretHistory: false, repoSettings: null, packageHealth: null } });

describe("ProjectChecks", () => {
  it("follows the general setting until a check is turned on or off for the project", async () => {
    const update = vi.spyOn(api, "updateProject").mockResolvedValue();
    const { user } = renderWithBoard(<ProjectChecks folder={shop} onGeneral={() => {}} />);
    const code = screen.getByRole("combobox", { name: "Risky patterns in the code" });
    expect(code).toHaveDisplayValue("General setting (on)");
    expect(screen.getByRole("combobox", { name: "Secrets in the git history" })).toHaveDisplayValue("Off");
    await user.selectOptions(code, "Off");
    expect(update).toHaveBeenCalledWith(shop.id, { name: "shop", importance: "normal", checks: { ...shop.checks, codeScan: false } });
    await user.selectOptions(screen.getByRole("combobox", { name: "Secrets in the git history" }), "General setting (on)");
    expect(update).toHaveBeenLastCalledWith(shop.id, expect.objectContaining({ checks: { ...shop.checks, secretHistory: null } }));
  });

  it("opens the general settings", async () => {
    const onGeneral = vi.fn();
    const { user } = renderWithBoard(<ProjectChecks folder={shop} onGeneral={onGeneral} />);
    await user.click(screen.getByRole("button", { name: "Open the general settings" }));
    expect(onGeneral).toHaveBeenCalled();
  });
});
