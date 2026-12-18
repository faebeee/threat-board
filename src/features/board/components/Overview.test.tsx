import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeFolder, makeNews, makePackage, makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { Overview } from "./Overview";

const shop = makeFolder();
const exploited = makePackage({ tier: "act", severity: "critical", exploited: true });
const django = makePackage({ name: "django", severity: "high" });

function setup() {
  const onOpenBoard = vi.fn();
  const r = renderWithBoard(<Overview folder={null} busy={false} onScope={vi.fn()} onOpenBoard={onOpenBoard} />, {
    snapshot: makeSnapshot({
      folders: [shop],
      packages: [exploited, django],
      news: [makeNews({ title: "lodash prototype pollution exploited", mentions: [{ label: "lodash", finding: true, folders: [shop.id] }] })],
    }),
  });
  return { ...r, onOpenBoard };
}

describe("Overview", () => {
  it("shows the threat level and opens the board filtered by a counter", async () => {
    const { user, onOpenBoard } = setup();
    expect(screen.getAllByRole("status").some((s) => /severe/i.test(s.textContent ?? ""))).toBe(true);
    await user.click(screen.getByRole("button", { name: /Critical/ }));
    expect(onOpenBoard).toHaveBeenCalledWith("critical");
  });

  it("lists what to act on first and opens its details", async () => {
    const { user } = setup();
    const actNow = screen.getByRole("table");
    expect(within(actNow).getAllByRole("row")).toHaveLength(3);
    await user.click(within(actNow).getByRole("row", { name: /^lodash/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("lodash");
  });

  it("stays when the project changes, so the globe can morph, but closes the open sheet", async () => {
    const { user, rerender } = setup();
    await user.click(within(screen.getByRole("table")).getByRole("row", { name: /^lodash/ }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    const globe = screen.getByLabelText(/^Exposure globe/);
    rerender(<Overview folder={shop} busy={false} onScope={vi.fn()} onOpenBoard={vi.fn()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText(/^Exposure globe/)).toBe(globe);
  });

  it("shows the intel that concerns the code, and opens the stream", async () => {
    const { user, onOpenBoard } = setup();
    expect(screen.getByText("lodash prototype pollution exploited")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open stream" }));
    expect(onOpenBoard).toHaveBeenCalledWith();
  });

  it("filters the map's lit dots", async () => {
    const { user } = setup();
    expect(screen.getByRole("button", { name: /^django/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Act now" }));
    expect(screen.getByRole("button", { name: "Act now" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /^django/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^lodash.*critical/ })).toBeInTheDocument();
  });
});
