import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeSnapshot } from "@/test/fixtures";
import { renderWithBoard } from "@/test/render";
import { ProjectPosture } from "./ProjectPosture";

describe("ProjectPosture", () => {
  it("shows the posture of one project", () => {
    renderWithBoard(<ProjectPosture folderId="/work/shop" name="shop" />);
    expect(screen.getByRole("region", { name: "Security posture of shop" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Supply chain of shop" })).toHaveTextContent("120installed packages");
  });

  it("shows nothing for a project it knows nothing about", () => {
    const { container } = renderWithBoard(<ProjectPosture folderId="/work/other" name="other" />, { snapshot: makeSnapshot() });
    expect(container).toBeEmptyDOMElement();
  });
});
