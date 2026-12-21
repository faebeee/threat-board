import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makePosture, makeSnapshot, NOW } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { PostureReadout } from "./PostureReadout";

const stats = () =>
  within(screen.getByRole("list", { name: "Security posture" }))
    .getAllByRole("listitem")
    .map((li) => [li.querySelector(".n")?.textContent, li.querySelector(".k")?.textContent, li.dataset.tone ?? null]);

describe("PostureReadout", () => {
  it("shows the key numbers of all projects", () => {
    renderWithBoard(<PostureReadout />);
    expect(stats()).toEqual([
      ["12%", "Exploit chance", "hot"],
      ["1", "Past target", "warm"],
      ["0", "Exploited", null],
      ["100%", "Checked", null],
    ]);
    expect(screen.queryByRole("button", { name: "Details" })).toBeNull();
  });

  it("shows one project, says what each number means, and opens the details", async () => {
    const quiet = makePosture({
      exposure: { scored: 0, chance: 0, exploited: [{ key: "k", folderId: "f", name: "a", since: NOW - 4 * 86_400 }] },
      coverage: { packages: 4, checked: 3 },
    });
    const snapshot = makeSnapshot({ posture: { all: makePosture(), projects: [{ folderId: "/work/shop", ...quiet }] } });
    const onDetails = vi.fn();
    const { user } = renderWithBoard(<PostureReadout folderId="/work/shop" onDetails={onDetails} />, { snapshot });
    expect(stats()).toEqual([
      ["—", "Exploit chance", null],
      ["1", "Past target", "warm"],
      ["1", "Exploited", "hot"],
      ["75%", "Checked", "warm"],
    ]);
    expect(screen.getByText(/Installed while exploited in attacks, the longest for 4 days/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Details" }));
    expect(onDetails).toHaveBeenCalled();
  });

  it("shows nothing for a project it knows nothing about", () => {
    const { container } = renderWithBoard(<PostureReadout folderId="/work/other" />);
    expect(container).toBeEmptyDOMElement();
  });
});
