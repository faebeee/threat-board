import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { openUrl } from "@/test/tauri";
import { ExternalLink } from "./ExternalLink";

describe("ExternalLink", () => {
  it("opens in the browser, not in the app window", async () => {
    render(
      <ExternalLink href="https://osv.dev" className="mono">
        OSV
      </ExternalLink>,
    );
    const link = screen.getByRole("link", { name: "OSV" });
    expect(link).toHaveClass("mono");
    await userEvent.setup().click(link);
    expect(openUrl).toHaveBeenCalledWith("https://osv.dev");
  });

  it("is plain text without an address", () => {
    render(<ExternalLink href="">No link</ExternalLink>);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("No link")).toBeInTheDocument();
  });
});
