import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeSnapshot, makeSource } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { FirstRun } from "./FirstRun";

describe("FirstRun", () => {
  it("asks for the first folder and lists the sources already read", async () => {
    const onChoose = vi.fn();
    const onGithub = vi.fn();
    const { user } = renderWithBoard(<FirstRun onChoose={onChoose} onGithub={onGithub} />, {
      snapshot: makeSnapshot({
        folders: [],
        sources: [makeSource(), makeSource({ id: "x", name: "Paused", enabled: false }), makeSource({ id: "e", name: "Broken", error: "HTTP 500" })],
      }),
    });
    expect(screen.getByRole("heading", { name: "Link your first project" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toContain(
      "01ScanLockfiles and manifests in the folder, and where your code imports each package.",
    );
    expect(screen.getByText("Security News")).toBeInTheDocument();
    expect(screen.getByText("HTTP 500")).toBeInTheDocument();
    expect(screen.queryByText("Paused")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Choose folder…" }));
    expect(onChoose).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Monitor a GitHub repository…" }));
    expect(onGithub).toHaveBeenCalled();
  });

  it("says when no source is turned on", () => {
    renderWithBoard(<FirstRun onChoose={() => {}} onGithub={() => {}} />, { snapshot: makeSnapshot({ folders: [], sources: [] }) });
    expect(screen.getByText("No sources turned on.")).toBeInTheDocument();
  });
});
