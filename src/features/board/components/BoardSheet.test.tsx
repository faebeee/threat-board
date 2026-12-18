import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/shared/api";
import { makeChanges, makeImage, makeIntelItem, makePackage, makeRisk, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { BoardSheet, type BoardSheetProps } from "./BoardSheet";

const row = makePackage();
const snapshot = makeSnapshot({ packages: [row], risks: [makeRisk()], images: [makeImage()] });
const report = makeIntelItem({
  id: "news:1",
  title: "Lodash flaw",
  rows: [row],
  related: [{ id: "news:2", source: "Other", title: "Also", url: "", published: NOW }],
});
const changes = makeChanges({ since: NOW - 60, new: [{ key: makeRisk().key, risk: true, folderId: "/work/shop", title: "Stripe key", detail: "", rank: 1 }] });

function setup(target: BoardSheetProps["target"]) {
  vi.spyOn(api, "fixPlan").mockResolvedValue({ title: "Update", command: null, steps: [], tests: null, blocked: null });
  const onOpen = vi.fn();
  const onClose = vi.fn();
  const view = renderWithBoard(<BoardSheet target={target} intel={[report]} changes={changes} onOpen={onOpen} onClose={onClose} />, { snapshot });
  return { ...view, onOpen, onClose };
}

describe("BoardSheet", () => {
  it("shows nothing without a target", () => {
    const { container } = setup(null);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    [{ kind: "package", key: row.key }, "lodash"],
    [{ kind: "risk", key: makeRisk().key }, "Stripe live key in .env"],
    [{ kind: "image", key: makeImage().key }, "node:16-alpine"],
    [{ kind: "intel", id: "news:2" }, "Lodash flaw"],
    [{ kind: "changes" }, "What changed"],
  ] as const)("opens the sheet for %o", (target, title) => {
    setup(target);
    expect(screen.getByRole("dialog", { name: title })).toBeInTheDocument();
  });

  it("shows nothing when the target is gone after a rescan", () => {
    const { container } = setup({ kind: "package", key: "gone" });
    expect(container).toBeEmptyDOMElement();
  });

  it("opens a package from a report and a finding from the changes", async () => {
    const first = setup({ kind: "intel", id: "news:1" });
    await first.user.click(screen.getByRole("button", { name: "Open lodash in shop" }));
    expect(first.onOpen).toHaveBeenCalledWith({ kind: "package", key: row.key });
    first.unmount();
    const second = setup({ kind: "changes" });
    await second.user.click(screen.getByRole("button", { name: "Stripe key" }));
    expect(second.onOpen).toHaveBeenCalledWith({ kind: "risk", key: makeRisk().key });
  });

  it("says which target closed", async () => {
    const target = { kind: "image", key: makeImage().key } as const;
    const { user, onClose } = setup(target);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledWith(target);
  });
});
