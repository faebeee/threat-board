import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { makeFinding, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { api } from "@/shared/api";
import { openUrl } from "@/test/tauri";
import { AdvisoryItem } from "./AdvisoryItem";

function setup(advisory = makeFinding()) {
  const onDismiss = vi.fn();
  const onRestore = vi.fn();
  render(
    <ul>
      <AdvisoryItem advisory={advisory} folderId="/work/shop" onDismiss={onDismiss} onRestore={onRestore} />
    </ul>,
  );
  return { onDismiss, onRestore, user: userEvent.setup() };
}

describe("AdvisoryItem", () => {
  it("links the advisory at OSV and lists its facts", async () => {
    const { user } = setup();
    expect(screen.getByRole("listitem")).toHaveTextContent("Command Injection in lodash");
    await user.click(screen.getByRole("link", { name: "CVE-2021-23337" }));
    expect(openUrl).toHaveBeenCalledWith("https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm");
  });

  it("falls back to the advisory id without a CVE", () => {
    setup(makeFinding({ cve: null }));
    expect(screen.getByRole("link", { name: "GHSA-35jh-r3h4-6jhm" })).toBeInTheDocument();
  });

  it("says when CISA lists it as exploited, and used by ransomware", () => {
    setup(makeFinding({ kev: { name: "lodash", description: "", added: "2025-01-02", ransomware: true } }));
    expect(screen.getByText("Exploited in attacks, listed by CISA on 2025-01-02. Used in ransomware campaigns")).toBeInTheDocument();
  });

  it("dismisses with a reason and the reason's review period", async () => {
    const { user, onDismiss } = setup();
    await user.selectOptions(screen.getByRole("combobox", { name: "Dismiss CVE-2021-23337" }), "Fix planned");
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledWith("Fix planned", 30);
  });

  it("says why an earlier dismissal no longer holds", () => {
    setup(makeFinding({ reopened: "Your code imports it now" }));
    expect(screen.getByText("Dismissed before, open again: Your code imports it now.")).toBeInTheDocument();
  });

  it("shows why it was dismissed, until when, and restores it", async () => {
    const { user, onRestore } = setup(makeFinding({ dismissed: "Wrong match", review: NOW + 30 * 86400 }));
    expect(screen.getByText(/Wrong match\. Look again by Jan 17, 2027\./)).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Restore" }));
    expect(onRestore).toHaveBeenCalled();
  });

  it("says when the code names none of the affected functions", () => {
    setup(makeFinding({ reach: { symbols: ["template"], calls: [] } }));
    expect(screen.getByText(/none of its files names the affected functions \(template\)/)).toBeInTheDocument();
  });

  it("lists the lines that call an affected function, and reveals them", async () => {
    const reveal = vi.spyOn(api, "reveal").mockResolvedValue();
    const advisory = makeFinding({ reach: { symbols: ["template"], calls: [{ path: "src/mail.ts", line: 12, symbol: "template" }] } });
    renderWithBoard(
      <ul>
        <AdvisoryItem advisory={advisory} folderId="/work/shop" onDismiss={vi.fn()} onRestore={vi.fn()} />
      </ul>,
    );
    expect(screen.getByText(/Your code calls template, which this advisory names as affected/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "src/mail.ts:12" }));
    expect(reveal).toHaveBeenCalledWith("/work/shop", "src/mail.ts", 12);
  });
});
