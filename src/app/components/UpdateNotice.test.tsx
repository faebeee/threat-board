import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { openUrl } from "@/test/tauri";
import { UpdateNotice } from "./UpdateNotice";

const update = { version: "0.6.0", notes: "## New\n- Faster saves", url: "https://github.com/faebeee/threat-board/releases/tag/v0.6.0" };

describe("UpdateNotice", () => {
  it("shows nothing while there is no newer release", () => {
    renderWithBoard(<UpdateNotice />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("opens the release page of the newer version", async () => {
    const { user } = renderWithBoard(<UpdateNotice />, { snapshot: makeSnapshot({ update }) });
    const button = screen.getByRole("button", { name: "Version 0.6.0 is out · See what's new" });
    expect(button).toHaveAttribute("title", "Pull the latest changes and run pnpm install:app to update");
    await user.click(button);
    expect(openUrl).toHaveBeenCalledWith(update.url);
  });
});
