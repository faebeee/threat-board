import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { UpdateNotice } from "./UpdateNotice";

const update = { version: "0.2.0", notes: "Faster saves", installing: false, error: null };

describe("UpdateNotice", () => {
  it("shows nothing while there is no new version", () => {
    renderWithBoard(<UpdateNotice />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("installs the new version on request", async () => {
    const install = vi.spyOn(api, "installUpdate").mockResolvedValue();
    const { user } = renderWithBoard(<UpdateNotice />, { snapshot: makeSnapshot({ update }) });
    await user.click(screen.getByRole("button", { name: "Version 0.2.0 is ready · Restart to update" }));
    expect(install).toHaveBeenCalledOnce();
  });

  it("shows why an install failed", async () => {
    vi.spyOn(api, "installUpdate").mockRejectedValue("Version 0.2.0 could not be installed: offline. Try again later.");
    const { user } = renderWithBoard(<UpdateNotice />, { snapshot: makeSnapshot({ update }) });
    await user.click(screen.getByRole("button", { name: /Restart to update/ }));
    expect(await screen.findByText(/could not be installed: offline/)).toBeInTheDocument();
  });

  it("says that it is installing", () => {
    renderWithBoard(<UpdateNotice />, { snapshot: makeSnapshot({ update: { ...update, installing: true } }) });
    expect(screen.getByRole("status")).toHaveTextContent("Installing version 0.2.0…");
  });
});
