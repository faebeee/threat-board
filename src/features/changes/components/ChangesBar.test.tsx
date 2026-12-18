import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, type Change } from "@/shared/api";
import { makeChanges, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ChangesBar } from "./ChangesBar";

const change = (key: string, o: Partial<Change> = {}): Change => ({ key, risk: false, folderId: "/work/shop", title: key, detail: "Details", rank: 1, ...o });

const changes = makeChanges({
  since: NOW - 86400,
  new: [change("django 3.2.1"), change("Stripe key", { risk: true })],
  worse: [change("express")],
  resolved: [change("axios")],
});

describe("ChangesBar", () => {
  it("summarises the changes and marks the board as seen", async () => {
    const markSeen = vi.spyOn(api, "markSeen").mockResolvedValue();
    const onOpen = vi.fn();
    const { user } = renderWithBoard(<ChangesBar changes={changes} onOpen={onOpen} />);
    expect(screen.getByRole("region", { name: "What changed" })).toHaveTextContent(
      "2 new, 1 more urgent, 1 resolved since you last marked the board as seen, yesterday",
    );
    await user.click(screen.getByRole("button", { name: "Show changes" }));
    expect(onOpen).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Mark as seen" }));
    expect(markSeen).toHaveBeenCalled();
  });

  it("is hidden before the first comparison", () => {
    const { container } = renderWithBoard(<ChangesBar changes={makeChanges()} onOpen={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says when nothing changed", () => {
    renderWithBoard(<ChangesBar changes={makeChanges({ since: NOW - 60 })} onOpen={() => {}} />);
    expect(screen.getByText("Nothing changed")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
