import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type Change } from "@/shared/api";
import { makeChanges, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ChangesSheet } from "./ChangesSheet";

const change = (key: string, o: Partial<Change> = {}): Change => ({ key, risk: false, folderId: "/work/shop", title: key, detail: "Details", rank: 1, ...o });

const changes = makeChanges({
  since: NOW - 86400,
  new: [change("django 3.2.1"), change("Stripe key", { risk: true })],
  worse: [change("express")],
  resolved: [change("axios")],
});

describe("ChangesSheet", () => {
  it("groups the changes and opens new findings, but not resolved ones", async () => {
    const onOpen = vi.fn();
    const { user } = renderWithBoard(<ChangesSheet changes={changes} onOpen={onOpen} onClose={() => {}} />);
    expect(screen.getByRole("heading", { name: "New · 2" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "More urgent than before · 1" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Resolved · 1" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "axios" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Stripe key" }));
    expect(onOpen).toHaveBeenCalledWith(changes.new[1]);
  });

  it("marks everything as seen and closes", async () => {
    const markSeen = vi.spyOn(api, "markSeen").mockResolvedValue();
    const onClose = vi.fn();
    const { user } = renderWithBoard(<ChangesSheet changes={changes} onOpen={() => {}} onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Mark all as seen" }));
    expect(markSeen).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});
