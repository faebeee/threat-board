import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeRisk } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { RiskSheet } from "./RiskSheet";

const secret = makeRisk();

const action = makeRisk({
  key: "a",
  id: "action:1",
  kind: "action",
  severity: "moderate",
  title: "actions/checkout@v4 is not pinned",
  fixable: true,
  url: "https://docs.example",
});

const old = makeRisk({ key: "d", kind: "eol", title: "Node.js 16 no longer gets security fixes", dismissed: "Upgrade is planned" });

describe("RiskSheet", () => {
  it("explains the risk, and dismisses it with a reason", async () => {
    const setDismissed = vi.spyOn(api, "setDismissed").mockResolvedValue();
    const reveal = vi.spyOn(api, "reveal").mockResolvedValue();
    const { user } = renderWithBoard(<RiskSheet risk={secret} onClose={() => {}} />);
    expect(screen.getByText("Critical")).toBeInTheDocument();
    expect(screen.getByText("Secrets · shop")).toBeInTheDocument();
    expect(screen.getByText(secret.advice)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: ".env:1" }));
    expect(reveal).toHaveBeenCalledWith(secret.folderId, ".env");
    await user.selectOptions(screen.getByRole("combobox", { name: "Dismiss" }), "Already revoked");
    expect(setDismissed).toHaveBeenCalledWith("/work/shop|risk", ["secret:1"], "Already revoked");
  });

  it("offers a fix when the app can make one, and links to more", async () => {
    vi.spyOn(api, "fixPlan").mockResolvedValue({ title: "Pin", command: null, steps: ["Pin actions/checkout to a commit"], tests: null, blocked: null });
    renderWithBoard(<RiskSheet risk={action} onClose={() => {}} />);
    expect(await screen.findByText("Pin actions/checkout to a commit")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "More about this" })).toBeInTheDocument();
  });

  it("restores a dismissed risk", async () => {
    const setDismissed = vi.spyOn(api, "setDismissed").mockResolvedValue();
    const { user } = renderWithBoard(<RiskSheet risk={old} onClose={() => {}} />);
    expect(screen.getByText("Dismissed: Upgrade is planned")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Restore" }));
    expect(setDismissed).toHaveBeenCalledWith("/work/shop|risk", [old.id], null);
  });
});
